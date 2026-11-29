import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema({
  vehicle_number:      { type: String },
  user_id:             { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  user_email:          { type: String, lowercase: true, trim: true },
  payment_type:        { type: String, enum: ['CHALLAN', 'PREMIUM_REPORT'], default: 'CHALLAN' },
  challan_ids:         { type: [mongoose.Schema.Types.ObjectId], ref: 'Challan', default: [] },
  subtotal:            { type: Number, default: 0 },
  service_fee:         { type: Number, default: 0 },
  gst_amount:           { type: Number, default: 0 },
  convenience_fee:     { type: Number, default: 0 },
  total_amount:        { type: Number, default: 0 },
  payment_method:      { type: String, default: 'Razorpay' },
  razorpay_order_id:   { type: String },
  razorpay_payment_id: { type: String },
  razorpay_signature:  { type: String },
  status:              { type: String, enum: ['SUCCESS', 'FAILED', 'REFUNDED', 'PENDING'], default: 'PENDING' },
  refund_reason:       { type: String },
  refunded_at:         { type: Date },
  paid_at:             { type: Date, default: Date.now },
  created_at:          { type: Date, default: Date.now }
});

paymentSchema.index({ razorpay_payment_id: 1 }, { unique: true, sparse: true });

export default mongoose.models.Payment || mongoose.model('Payment', paymentSchema);
