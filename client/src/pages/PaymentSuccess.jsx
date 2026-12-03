import { Link, useLocation, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import PageHeader from '../components/PageHeader'
import { saveUserPayment } from '../utils/userStorage'
import { useAuth } from '../context/AuthContext'

const formatAmount = (amount) =>
  `₹${(Number(amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const COMPANY_DETAILS = {
  name: 'Challan One Private Limited',
  address: 'Ground Floor WZ-96E NEW-2, KH. NO. 3978/1932 Ring Road, New Delhi',
  phone: '9220372007',
  email: 'challanone1111@gmail.com',
  gstin: '07AAOCC2011J1ZU',
  state: '07-Delhi'
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character])
}

function amountInWords(amount) {
  const ones = [
    'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ]
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

  const underThousand = (number) => {
    const words = []
    if (number >= 100) {
      words.push(`${ones[Math.floor(number / 100)]} Hundred`)
      number %= 100
    }
    if (number >= 20) {
      words.push(tens[Math.floor(number / 10)])
      number %= 10
    }
    if (number > 0) words.push(ones[number])
    return words.join(' ')
  }

  const groups = [
    [10000000, 'Crore'],
    [100000, 'Lakh'],
    [1000, 'Thousand'],
    [1, '']
  ]
  let rupees = Math.floor(Number(amount) || 0)
  let paise = Math.round(((Number(amount) || 0) - rupees) * 100)
  if (paise === 100) {
    rupees += 1
    paise = 0
  }

  const words = []
  for (const [value, label] of groups) {
    const group = Math.floor(rupees / value)
    if (group > 0) {
      words.push(underThousand(group))
      if (label) words.push(label)
      rupees %= value
    }
  }
  const rupeeWords = words.join(' ') || 'Zero'
  return `${rupeeWords} Rupees${paise ? ` and ${underThousand(paise)} Paise` : ''} Only`
}

export default function PaymentSuccess() {
  const location = useLocation()
  const { receipt } = location.state || {}
  const { user } = useAuth()

  useEffect(() => {
    if (receipt) saveUserPayment(receipt, user?.id)
  }, [receipt, user?.id])

  if (!receipt) return <Navigate to="/" replace />

  const formatDate = (isoString) => {
    const date = new Date(isoString)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleString('en-IN', {
      year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit'
    })
  }

  const challans = Array.isArray(receipt.challans) ? receipt.challans : []
  const orderId = receipt.id?.replace(/^RCPT-/, '').slice(-7) || receipt.id
  const serviceFee = Number(receipt.serviceFee) || 0
  const gstAmount = Number(receipt.gstAmount) || 0
  const challanNumbers = challans
    .map((challan) => challan.challanNumber || challan.noticeId || challan.id)
    .filter(Boolean)
    .join(', ') || '—'
  const customerName = receipt.customerName || challans.find((challan) => challan.accusedName)?.accusedName || user?.name || '—'
  const state = receipt.state || challans.find((challan) => challan.state || challan.stateName)?.state ||
    challans.find((challan) => challan.state || challan.stateName)?.stateName || '—'
  const invoiceNumber = receipt.invoiceNumber || receipt.id

  const handleDownload = () => {
    const w = window.open('', '_blank')
    if (!w) {
      window.alert('Please allow pop-ups to print or save your payment slip.')
      return
    }

    const values = {
      invoiceNumber,
      invoiceDate: formatDate(receipt.paidAt),
      paymentRef: receipt.razorpayPaymentId || receipt.id,
      paymentMode: receipt.paymentMode || 'Razorpay',
      customerName,
      vehicleNumber: receipt.vehicleNumber || '—',
      challanNumbers,
      state,
      subtotal: formatAmount(receipt.subtotal),
      serviceFee: formatAmount(serviceFee),
      gstAmount: formatAmount(gstAmount),
      total: formatAmount(receipt.totalAmount),
      amountWords: amountInWords(receipt.totalAmount),
      challanCount: challans.length,
      customerEmail: receipt.userEmail || user?.email || '—',
      status: receipt.status === 'SUCCESS' ? 'PAID' : 'PENDING',
      paymentId: receipt.razorpayPaymentId || receipt.id,
      companyName: COMPANY_DETAILS.name,
      companyAddress: COMPANY_DETAILS.address,
      companyPhone: COMPANY_DETAILS.phone,
      companyEmail: COMPANY_DETAILS.email,
      companyGstin: COMPANY_DETAILS.gstin,
      companyState: COMPANY_DETAILS.state
    }
    const safe = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, escapeHTML(value)])
    )
    const challanRows = challans.map((challan) => {
      const identifier = challan.challanNumber || challan.noticeId || challan.id || '—'
      const offence = challan.offenceDetails || challan.offenseDetails || challan.type || '—'
      const challanDate = challan.date || challan.challanDate || challan.offenceDate || '—'
      const location = challan.location || challan.challanPlace || challan.description || '—'
      return `<tr><td>${escapeHTML(identifier)}</td><td>${escapeHTML(offence)}</td><td>${escapeHTML(challanDate)}</td><td>${escapeHTML(location)}</td><td>${escapeHTML(formatAmount(challan.amount))}</td></tr>`
    }).join('') || '<tr><td colspan="5">No challan details available</td></tr>'
    const receiptHTML = `
      <!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Payment Slip - ${safe.invoiceNumber}</title>
      <style>
        *{box-sizing:border-box}
        body{margin:0;padding:24px;background:#eef2f6;color:#202833;font-family:Arial,Helvetica,sans-serif;font-size:13px}
        .slip{max-width:760px;min-height:1000px;margin:0 auto;padding:52px 62px;background:#fff;border:1px solid #e3e8ee}
        .header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px}
        .brand{display:flex;align-items:center;gap:10px;color:#1b3550}
        .brand img{width:42px;height:42px;object-fit:contain}
        .brand-name{font-size:25px;font-weight:800;letter-spacing:-.7px}
        .company{margin:16px 0 0;color:#586474;font-size:11px;line-height:1.55}
        .slip-title{text-align:right;color:#1b3550}
        .slip-title h1{margin:0;font-size:18px}
        .slip-title p{margin:5px 0;font-size:12px;font-weight:700}
        .paid{margin-top:14px;color:#16804b;font-size:15px;font-weight:800}
        .divider{height:2px;margin:27px 0 14px;background:#5685ca}
        table{width:100%;border-collapse:collapse}
        .details{margin:0 0 22px}
        .details th,.details td{padding:10px;border:1px solid #dce3ea;text-align:left;line-height:1.3}
        .details th{width:16%;background:#f1f5f9;font-weight:700}
        .details td{width:34%}
        h2{margin:24px 0 8px;color:#1b3550;font-size:13px;font-style:italic;text-transform:uppercase}
        .breakdown th{padding:12px 10px;background:#1b3550;color:#fff;text-align:left}
        .breakdown th:last-child,.breakdown td:last-child{text-align:right}
        .breakdown td{padding:12px 10px;border:1px solid #dce3ea}
        .challans th:last-child,.challans td:last-child{text-align:right}
        .challans td{vertical-align:top}
        .total{display:flex;justify-content:space-between;align-items:center;margin-top:14px;padding:18px 14px;background:#1b3550;color:#fff}
        .total strong{font-size:24px}
        .words{margin:12px 8px;color:#586474;font-size:11px}
        .confirmation{margin-top:26px;line-height:1.55}
        .confirmation h2{margin-bottom:8px}
        .footer{margin-top:32px;padding-top:14px;border-top:1px solid #e1e6eb;text-align:center;color:#1b3550}
        .footer p{margin:6px 0}
        .muted{color:#586474;font-size:11px}
        @page{size:A4;margin:0}
        @media print{body{padding:0;background:#fff}.slip{max-width:none;min-height:297mm;margin:0;padding:18mm 19mm;border:0}}
        @media(max-width:600px){body{padding:0}.slip{min-height:0;padding:24px}.details th,.details td{padding:7px;font-size:11px}.brand-name{font-size:20px}}
      </style></head><body>
        <main class="slip">
          <header class="header">
            <div>
              <div class="brand"><img src="${window.location.origin}/logo-emblem.svg" alt="ChallanOne logo"><span class="brand-name">CHALLAN ONE</span></div>
              <p class="company"><strong>${safe.companyName}</strong><br>${safe.companyAddress}<br>Phone: ${safe.companyPhone}<br>Email: ${safe.companyEmail}<br>GSTIN: ${safe.companyGstin}<br>State: ${safe.companyState}</p>
            </div>
            <div class="slip-title">
              <h1>PAYMENT SLIP</h1>
              <p>Tax Invoice / Receipt</p>
              <div class="paid">● ${safe.status}</div>
            </div>
          </header>
          <div class="divider"></div>
          <table class="details">
            <tbody>
              <tr><th>Invoice No.</th><td>${safe.invoiceNumber}</td><th>Invoice Date</th><td>${safe.invoiceDate}</td></tr>
              <tr><th>Payment Ref.</th><td>${safe.paymentRef}</td><th>Payment Mode</th><td>${safe.paymentMode}</td></tr>
            </tbody>
          </table>
          <h2>Customer &amp; Vehicle Details</h2>
          <table class="details">
            <tbody>
              <tr><th>Customer Name</th><td>${safe.customerName}</td><th>Vehicle No.</th><td>${safe.vehicleNumber}</td></tr>
              <tr><th>Challan No.</th><td>${safe.challanNumbers}</td><th>State</th><td>${safe.state}</td></tr>
            </tbody>
          </table>
          <h2>Paid Challan Details</h2>
          <table class="breakdown challans">
            <thead><tr><th>Challan No.</th><th>Offence</th><th>Date</th><th>Location</th><th>Fine (INR)</th></tr></thead>
            <tbody>${challanRows}</tbody>
          </table>
          <h2>Payment Breakdown</h2>
          <table class="breakdown">
            <thead><tr><th>Description</th><th>Amount (INR)</th></tr></thead>
            <tbody>
              <tr><td>Traffic Challan Amount (${safe.challanCount} challan${values.challanCount === 1 ? '' : 's'})</td><td>${safe.subtotal}</td></tr>
              <tr><td>Legal / Service Fee</td><td>${safe.serviceFee}</td></tr>
              <tr><td>GST @ 18% on Legal / Service Fee</td><td>${safe.gstAmount}</td></tr>
            </tbody>
          </table>
          <div class="total"><span>TOTAL AMOUNT PAID</span><strong>${safe.total}</strong></div>
          <p class="words">Amount in words: ${safe.amountWords}</p>
          <section class="confirmation">
            <h2>Payment Confirmation</h2>
            <p>This receipt confirms that the above amount was received through the Challan One portal. The traffic challan amount and service fee are shown separately for reference.</p>
          </section>
          <footer class="footer">
            <p><strong>Thank you for choosing Challan One.</strong></p>
            <p class="muted">Challan One | challanone.com | ${safe.customerEmail}</p>
            <p class="muted">Payment ID: ${safe.paymentId}</p>
          </footer>
        </main>
      </body></html>`

    w.document.write(receiptHTML)
    w.document.close()
    w.focus()
    setTimeout(() => w.print(), 250)
  }

  return (
    <div className="screen">
      <PageHeader title="Order Summary" />

      <div className="screen-content">
        <div className="container-main py-8 md:py-12 space-y-8">
          <div className="surface-card p-5 text-center md:p-6">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-xl font-bold text-emerald-600" aria-hidden="true">
              ✓
            </div>
            <h1 className="mt-3 text-[20px] font-bold text-slate-900">Payment Successful</h1>
            {orderId && (
              <p className="mt-2 text-[12px] text-slate-500">
                Order ID <span className="font-semibold text-slate-700">#{orderId}</span>
              </p>
            )}
          </div>

          <div className="surface-card p-5 md:p-6 animate-fade-up">
            <h3 className="text-[16px] font-bold text-slate-900">Payment Summary</h3>
            <p className="text-[13px] text-slate-500 mt-0.5">
              {challans.length} challan(s) · {receipt.vehicleNumber}
            </p>
            <p className="mt-2 text-[12px] text-slate-500">
              This confirms your payment to ChallanOne. Government challan settlement is separate, and the challan status changes only when confirmed by the authority.
            </p>
            <div className="mt-4 divide-y divide-slate-100 text-[13px]">
              <Row label="Traffic Challan Amount" value={formatAmount(receipt.subtotal)} />
              <Row label="Legal / Service Fee" value={formatAmount(serviceFee)} />
              <Row label="GST @ 18% on Legal / Service Fee" value={formatAmount(gstAmount)} />
              <Row label="Total Amount Paid" value={formatAmount(receipt.totalAmount)} />
              <Row label="Receipt ID" value={receipt.id} />
              <Row label="Date" value={formatDate(receipt.paidAt)} />
            </div>
            {challans.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <h4 className="text-[13px] font-bold text-slate-900">Paid challan details</h4>
                <div className="mt-2 divide-y divide-slate-100">
                  {challans.map((challan, index) => (
                    <div key={challan.id || challan.noticeId || challan.challanNumber || index} className="py-3 first:pt-1">
                      <p className="text-[12px] font-semibold text-slate-800">
                        {challan.challanNumber || challan.noticeId || challan.id || 'Challan details unavailable'}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {challan.offenceDetails || challan.offenseDetails || challan.type || 'Offence details unavailable'}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {challan.date || challan.challanDate || challan.offenceDate || 'Date unavailable'}
                        {' · '}
                        {challan.location || challan.challanPlace || challan.description || 'Location unavailable'}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold text-slate-700">
                        Fine: {formatAmount(challan.amount)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button onClick={handleDownload} className="btn-primary flex-1">
              Download Payment Slip
            </button>
            <Link to="/profile" className="btn-secondary flex-1">View in Profile</Link>
            <Link to="/" className="btn-ghost flex-1 justify-center">Home</Link>
          </div>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-semibold text-slate-900">{value || '—'}</span>
    </div>
  )
}
