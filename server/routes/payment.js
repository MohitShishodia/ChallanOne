import express from 'express';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import mongoose from 'mongoose';
import PaymentModel from '../models/Payment.js';
import ReceiptModel from '../models/Receipt.js';
import UserModel from '../models/User.js';
import { emitPaymentEvent } from '../utils/searchLogger.js';
import { calculateChallanPayment } from '../utils/paymentPricing.js';
import { optionalUserAuth, userAuth } from '../middleware/userAuth.js';

const router = express.Router();

const razorpayKeyId = process.env.RAZORPAY_KEY_ID;
const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;
const razorpayWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
const isProduction = process.env.NODE_ENV === 'production';
const razorpayConfigured =
  Boolean(razorpayKeyId && razorpayKeySecret) &&
  !/replace|placeholder/i.test(`${razorpayKeyId} ${razorpayKeySecret}`) &&
  (!isProduction || razorpayKeyId.startsWith('rzp_live_'));
const razorpay = razorpayConfigured
  ? new Razorpay({ key_id: razorpayKeyId, key_secret: razorpayKeySecret })
  : null;
const PREMIUM_REPORT_PRICE_PAISE = 500;

function requireRazorpay(req, res, next) {
  if (!razorpayConfigured) {
    const message = isProduction
      ? 'Live Razorpay credentials are not configured'
      : 'Razorpay credentials are not configured';
    return res.status(503).json({ success: false, message });
  }
  next();
}

function verifyWebhookSignature(rawBody, signature) {
  if (!Buffer.isBuffer(rawBody) || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) {
    return false;
  }

  const expectedSignature = crypto
    .createHmac('sha256', razorpayWebhookSecret)
    .update(rawBody)
    .digest();
  return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), expectedSignature);
}

async function saveRazorpayPayment(paymentId, fields, { preserveSuccess = false } = {}) {
  const filter = { razorpay_payment_id: paymentId };
  if (preserveSuccess) filter.status = { $ne: 'SUCCESS' };

  try {
    return await PaymentModel.findOneAndUpdate(
      filter,
      { $set: fields, $setOnInsert: { razorpay_payment_id: paymentId } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;

    const storedPayment = await PaymentModel.findOne({ razorpay_payment_id: paymentId });
    if (!storedPayment) throw error;
    if (preserveSuccess && storedPayment.status === 'SUCCESS') return storedPayment;

    const updatedPayment = await PaymentModel.findOneAndUpdate(
      { razorpay_payment_id: paymentId },
      { $set: fields },
      { new: true, runValidators: true }
    );
    if (!updatedPayment) throw error;
    return updatedPayment;
  }
}

router.post('/webhook', (req, res, next) => {
  if (!razorpayWebhookSecret) {
    return res.status(503).json({ success: false, message: 'Razorpay webhook secret is not configured' });
  }
  next();
}, requireRazorpay, async (req, res) => {
  const signature = req.get('x-razorpay-signature');
  if (!verifyWebhookSignature(req.body, signature)) {
    return res.status(400).json({ success: false, message: 'Invalid webhook signature' });
  }

  let webhookEvent;
  try {
    webhookEvent = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.status(400).json({ success: false, message: 'Invalid webhook payload' });
  }

  if (!['payment.captured', 'payment.failed'].includes(webhookEvent.event)) {
    return res.json({ success: true, message: 'Webhook event ignored' });
  }

  const paymentStatus = webhookEvent.event === 'payment.captured' ? 'SUCCESS' : 'FAILED';
  const payment = webhookEvent.payload?.payment?.entity;
  if (
    typeof payment?.id !== 'string' || !payment.id ||
    typeof payment?.order_id !== 'string' || !payment.order_id ||
    !Number.isSafeInteger(payment.amount) || payment.amount < 100
  ) {
    return res.status(400).json({ success: false, message: 'Invalid payment webhook payload' });
  }

  try {
    const order = await razorpay.orders.fetch(payment.order_id);
    const notes = order.notes || {};
    const totalAmount = payment.amount / 100;
    const noteAmount = key => Number.isFinite(Number(notes[key])) ? Number(notes[key]) : 0;
    const isChallanPayment = notes.product === 'challan_payment';
    const paidAt = payment.created_at
      ? new Date(payment.created_at * 1000)
      : new Date();

    await saveRazorpayPayment(payment.id, {
      vehicle_number: notes.vehicleNumber || undefined,
      user_id: notes.userId || undefined,
      user_email: notes.userEmail || undefined,
      payment_type: notes.product === 'premium_report' ? 'PREMIUM_REPORT' : 'CHALLAN',
      total_amount: totalAmount,
      subtotal: isChallanPayment ? noteAmount('subtotal') : totalAmount,
      service_fee: noteAmount('serviceFee'),
      gst_amount: noteAmount('gstAmount'),
      convenience_fee: noteAmount('convenienceFee'),
      payment_method: payment.method || 'Razorpay',
      razorpay_order_id: payment.order_id,
      status: paymentStatus,
      paid_at: paidAt
    }, { preserveSuccess: paymentStatus === 'FAILED' });

    console.log(`✅ Razorpay ${webhookEvent.event} webhook processed for payment ${payment.id}`);
    return res.json({ success: true });
  } catch (error) {
    console.error('Razorpay webhook processing error:', error);
    return res.status(500).json({ success: false, message: 'Failed to process payment webhook' });
  }
});

// Create Razorpay order
router.post('/create-order', optionalUserAuth, requireRazorpay, async (req, res) => {
  try {
    const { vehicleNumber, challans, userEmail, customerName } = req.body || {};
    let pricing;
    try {
      pricing = calculateChallanPayment(challans);
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
    const amountInPaise = pricing.totalPaise;

    const receiptId = `RCPT-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;

    const options = {
      amount: amountInPaise,
      currency: 'INR',
      receipt: receiptId,
      notes: {
        product: 'challan_payment',
        vehicleNumber: String(vehicleNumber || '').trim().toUpperCase(),
        customerName: String(customerName || '').trim().slice(0, 100),
        userEmail: req.user?.email || userEmail || '',
        userId: req.user?.userId || '',
        subtotal: String(pricing.subtotal),
        serviceFee: String(pricing.serviceFee),
        gstAmount: String(pricing.gstAmount),
        convenienceFee: String(pricing.convenienceFee),
        totalAmount: String(pricing.total),
        challanCount: String(pricing.challanCount),
        courtChallanCount: String(pricing.courtChallanCount),
        eChallanCount: String(pricing.eChallanCount)
      }
    };

    const order = await razorpay.orders.create(options);

    return res.json({
      success: true,
      order: { id: order.id, amount: order.amount, currency: order.currency, receipt: order.receipt },
      key: process.env.RAZORPAY_KEY_ID
    });
  } catch (error) {
    console.error('Create order error:', error);
    const isAuthenticationError = error?.statusCode === 401 || error?.error?.statusCode === 401;
    return res
      .status(isAuthenticationError ? 401 : 500)
      .json({
        success: false,
        message: isAuthenticationError ? 'Razorpay authentication failed' : 'Failed to create order'
      });
  }
});

router.post('/premium-report/create-order', optionalUserAuth, requireRazorpay, async (req, res) => {
  try {
    const receiptId = `PRM-${Date.now()}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    const order = await razorpay.orders.create({
      amount: PREMIUM_REPORT_PRICE_PAISE,
      currency: 'INR',
      receipt: receiptId,
      notes: {
        product: 'premium_report',
        userEmail: String(req.user?.email || req.body?.userEmail || '').trim().slice(0, 254),
        userId: req.user?.userId || ''
      }
    });

    return res.json({
      success: true,
      order: { id: order.id, amount: order.amount, currency: order.currency, receipt: order.receipt },
      key: razorpayKeyId
    });
  } catch (error) {
    console.error('Create premium report order error:', error);
    const isAuthenticationError = error?.statusCode === 401 || error?.error?.statusCode === 401;
    return res.status(isAuthenticationError ? 401 : 500).json({
      success: false,
      message: isAuthenticationError ? 'Razorpay authentication failed' : 'Failed to create order'
    });
  }
});

router.post('/premium-report/verify', optionalUserAuth, requireRazorpay, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (
      typeof razorpay_order_id !== 'string' || !razorpay_order_id.trim() ||
      typeof razorpay_payment_id !== 'string' || !razorpay_payment_id.trim() ||
      typeof razorpay_signature !== 'string' || !/^[a-f\d]{64}$/i.test(razorpay_signature)
    ) {
      return res.status(400).json({ success: false, message: 'Missing payment verification fields' });
    }

    const expectedSignature = crypto
      .createHmac('sha256', razorpayKeySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest();
    if (!crypto.timingSafeEqual(Buffer.from(razorpay_signature, 'hex'), expectedSignature)) {
      return res.status(400).json({ success: false, message: 'Payment verification failed' });
    }

    const order = await razorpay.orders.fetch(razorpay_order_id);
    if (
      order.id !== razorpay_order_id ||
      order.amount !== PREMIUM_REPORT_PRICE_PAISE ||
      order.amount_paid !== PREMIUM_REPORT_PRICE_PAISE ||
      order.status !== 'paid' ||
      order.currency !== 'INR' ||
      order.notes?.product !== 'premium_report'
    ) {
      return res.status(400).json({ success: false, message: 'Invalid premium report order' });
    }
    if (req.user?.userId && order.notes.userId && req.user.userId !== order.notes.userId) {
      return res.status(403).json({ success: false, message: 'This payment belongs to another account' });
    }

    await saveRazorpayPayment(razorpay_payment_id, {
      user_id: order.notes.userId || req.user?.userId || undefined,
      user_email: order.notes.userEmail || undefined,
      payment_type: 'PREMIUM_REPORT',
      subtotal: PREMIUM_REPORT_PRICE_PAISE / 100,
      convenience_fee: 0,
      total_amount: PREMIUM_REPORT_PRICE_PAISE / 100,
      payment_method: 'Razorpay',
      razorpay_order_id,
      razorpay_signature,
      status: 'SUCCESS',
      paid_at: new Date()
    });

    return res.json({ success: true, message: 'Payment verified successfully' });
  } catch (error) {
    console.error('Premium report payment verification error:', error);
    return res.status(500).json({ success: false, message: 'Payment verification failed' });
  }
});

// Verify payment and store receipt
router.post('/verify', optionalUserAuth, requireRazorpay, async (req, res) => {
  try {
    const {
      razorpay_order_id, razorpay_payment_id, razorpay_signature,
      vehicleNumber, challans, userEmail, customerName
    } = req.body || {};

    if (
      typeof razorpay_order_id !== 'string' || !razorpay_order_id.trim() ||
      typeof razorpay_payment_id !== 'string' || !razorpay_payment_id.trim() ||
      typeof razorpay_signature !== 'string' || !razorpay_signature.trim()
    ) {
      return res.status(400).json({ success: false, message: 'Missing payment verification fields' });
    }
    let pricing;
    try {
      pricing = calculateChallanPayment(challans);
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    // Verify signature
    const sign = razorpay_order_id + '|' + razorpay_payment_id;
    const expectedSign = crypto.createHmac('sha256', razorpayKeySecret).update(sign).digest();
    const suppliedSign = /^[a-f\d]{64}$/i.test(razorpay_signature)
      ? Buffer.from(razorpay_signature, 'hex')
      : null;

    if (!suppliedSign || !crypto.timingSafeEqual(suppliedSign, expectedSign)) {
      return res.status(400).json({ success: false, message: 'Payment verification failed' });
    }

    const order = await razorpay.orders.fetch(razorpay_order_id);
    if (order.id !== razorpay_order_id) {
      return res.status(400).json({ success: false, message: 'Invalid payment order' });
    }
    if (
      order.notes?.product !== 'challan_payment' ||
      order.amount !== pricing.totalPaise ||
      order.amount_paid !== pricing.totalPaise ||
      order.status !== 'paid' ||
      order.currency !== 'INR' ||
      Number(order.notes.subtotal) !== pricing.subtotal ||
      Number(order.notes.serviceFee) !== pricing.serviceFee ||
      Number(order.notes.gstAmount) !== pricing.gstAmount ||
      Number(order.notes.convenienceFee) !== pricing.convenienceFee ||
      Number(order.notes.totalAmount) !== pricing.total ||
      Number(order.notes.challanCount) !== pricing.challanCount ||
      Number(order.notes.courtChallanCount) !== pricing.courtChallanCount ||
      Number(order.notes.eChallanCount) !== pricing.eChallanCount ||
      (order.notes.vehicleNumber &&
        order.notes.vehicleNumber !== String(vehicleNumber || '').trim().toUpperCase())
    ) {
      return res.status(400).json({ success: false, message: 'Payment amount does not match challan fees' });
    }
    if (req.user?.userId && order.notes?.userId && req.user.userId !== order.notes.userId) {
      return res.status(403).json({ success: false, message: 'This payment belongs to another account' });
    }

    const paymentVehicleNumber = order.notes.vehicleNumber || vehicleNumber;
    const paymentUserId = order.notes?.userId || req.user?.userId || undefined;
    const paymentUserEmail = req.user?.email || order.notes?.userEmail || userEmail;
    const paymentCustomerName = String(order.notes?.customerName || customerName || '').trim();
    const receiptCustomerName =
      paymentCustomerName || challans.find(challan => challan?.accusedName)?.accusedName || '';
    console.log('💳 Payment signature verified; saving payment to MongoDB...');

    const receiptNumber = `RCPT-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
    const now = new Date();
    const financialYearStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const financialYear = `${financialYearStart}-${String(financialYearStart + 1).slice(-2)}`;
    const invoiceNumber = `CO/${financialYear}/${String(now.getTime()).slice(-8)}`;
    const firstStateChallan = challans.find(challan => challan?.state || challan?.stateName);
    const state = firstStateChallan?.state || firstStateChallan?.stateName || '';
    const challanDbIds = challans
      .map(challan => challan?.dbId)
      .filter(id => mongoose.isValidObjectId(id));

    const payment = await saveRazorpayPayment(razorpay_payment_id, {
      user_id: paymentUserId,
      vehicle_number: paymentVehicleNumber,
      user_email: paymentUserEmail,
      challan_ids: challanDbIds,
      subtotal: pricing.subtotal,
      service_fee: pricing.serviceFee,
      gst_amount: pricing.gstAmount,
      convenience_fee: pricing.convenienceFee,
      total_amount: pricing.total,
      payment_method: 'Razorpay',
      razorpay_order_id,
      razorpay_signature,
      status: 'SUCCESS',
      paid_at: new Date()
    });

    // Store receipt in MongoDB
    try {
      await ReceiptModel.create({
        payment_id: payment._id,
        receipt_number: receiptNumber,
        vehicle_number: paymentVehicleNumber,
        user_id: paymentUserId,
        user_email: paymentUserEmail,
        customer_name: receiptCustomerName,
        invoice_number: invoiceNumber,
        state,
        razorpay_payment_id,
        payment_method: 'Razorpay',
        challan_details: challans,
        subtotal: pricing.subtotal,
        service_fee: pricing.serviceFee,
        gst_amount: pricing.gstAmount,
        amount_paid: pricing.total,
        payment_date: now,
        email_sent: false,
        sms_sent: false
      });
    } catch (receiptError) {
      console.error('Receipt insert error:', receiptError);
    }

    console.log('✅ Payment stored successfully in MongoDB');

    emitPaymentEvent(req, {
      vehicleNumber: paymentVehicleNumber,
      amount: pricing.total,
      challansCount: challans.length,
      paymentId: razorpay_payment_id
    });

    const receipt = {
      id: receiptNumber,
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      userId: paymentUserId,
      userEmail: paymentUserEmail,
      customerName: receiptCustomerName,
      invoiceNumber,
      state,
      vehicleNumber: paymentVehicleNumber,
      challans,
      subtotal: pricing.subtotal,
      serviceFee: pricing.serviceFee,
      gstAmount: pricing.gstAmount,
      convenienceFee: pricing.convenienceFee,
      totalAmount: pricing.total,
      status: 'SUCCESS',
      paidAt: now.toISOString(),
      paymentMode: 'Razorpay'
    };

    return res.json({ success: true, message: 'Payment verified successfully', receipt });
  } catch (error) {
    console.error('Verify payment error:', error);
    return res.status(500).json({ success: false, message: 'Payment verification failed' });
  }
});

// Get receipt by ID
router.get('/receipt/:id', async (req, res) => {
  try {
    const receipt = await ReceiptModel.findOne({ receipt_number: req.params.id });

    if (!receipt) {
      return res.status(404).json({ success: false, message: 'Receipt not found' });
    }

    return res.json({
      success: true,
      receipt: {
        id: receipt.receipt_number,
        vehicleNumber: receipt.vehicle_number,
        customerName: receipt.customer_name,
        invoiceNumber: receipt.invoice_number,
        state: receipt.state,
        challans: receipt.challan_details,
        subtotal: receipt.subtotal,
        serviceFee: receipt.service_fee,
        gstAmount: receipt.gst_amount,
        totalAmount: receipt.amount_paid,
        razorpayPaymentId: receipt.razorpay_payment_id,
        paymentMode: receipt.payment_method || 'Razorpay',
        status: 'SUCCESS',
        userEmail: receipt.user_email,
        paidAt: receipt.payment_date
      }
    });
  } catch (error) {
    console.error('Get receipt error:', error);
    return res.status(500).json({ success: false, message: 'Failed to get receipt' });
  }
});

// Get all receipts for user
router.get('/user-receipts', userAuth, async (req, res) => {
  try {
    const normalizedEmail = String(req.user.email).trim().toLowerCase();
    const accountsWithEmail = await UserModel.countDocuments({ email: normalizedEmail });
    const receiptFilters = [{ user_id: req.user.userId }];
    if (accountsWithEmail === 1) {
      receiptFilters.push({
        user_email: normalizedEmail,
        user_id: null
      });
    }
    const receipts = await ReceiptModel.find({ $or: receiptFilters }).sort({ payment_date: -1 });

    const formattedReceipts = receipts.map(r => ({
      id: r.receipt_number,
      userId: r.user_id?.toString() || req.user.userId,
      vehicleNumber: r.vehicle_number,
      customerName: r.customer_name,
      invoiceNumber: r.invoice_number,
      state: r.state,
      challans: r.challan_details,
      subtotal: r.subtotal,
      serviceFee: r.service_fee,
      gstAmount: r.gst_amount,
      totalAmount: r.amount_paid,
      razorpayPaymentId: r.razorpay_payment_id,
      paymentMode: r.payment_method || 'Razorpay',
      status: 'SUCCESS',
      userEmail: r.user_email,
      paidAt: r.payment_date
    }));

    return res.json({ success: true, receipts: formattedReceipts });
  } catch (error) {
    console.error('Get user receipts error:', error);
    return res.status(500).json({ success: false, message: 'Failed to get receipts' });
  }
});

export default router;
