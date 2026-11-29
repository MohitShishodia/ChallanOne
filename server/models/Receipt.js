import mongoose from 'mongoose';

const receiptSchema = new mongoose.Schema({
  payment_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
  receipt_number:  { type: String, required: true, unique: true },
  vehicle_number:  { type: String },
  user_id:         { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  user_email:      { type: String, lowercase: true, trim: true },
  customer_name:   { type: String, trim: true },
  invoice_number:  { type: String, trim: true },
  state:           { type: String, trim: true },
  razorpay_payment_id: { type: String },
  payment_method:  { type: String, default: 'Razorpay' },
  challan_details: { type: mongoose.Schema.Types.Mixed },
  subtotal:        { type: Number, default: 0 },
  service_fee:     { type: Number, default: 0 },
  gst_amount:      { type: Number, default: 0 },
  amount_paid:     { type: Number, default: 0 },
  payment_date:    { type: Date, default: Date.now },
  email_sent:      { type: Boolean, default: false },
  sms_sent:        { type: Boolean, default: false },
  created_at:      { type: Date, default: Date.now }
});

export default mongoose.models.Receipt || mongoose.model('Receipt', receiptSchema);
