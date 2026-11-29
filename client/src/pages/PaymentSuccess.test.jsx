import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PaymentSuccess from './PaymentSuccess'
import { renderWithRouter } from '../test/testUtils'

describe('PaymentSuccess payment slip', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('prints the invoice details and itemized per-challan fees', async () => {
    const user = userEvent.setup()
    const popup = {
      document: { write: vi.fn(), close: vi.fn() },
      focus: vi.fn(),
      print: vi.fn()
    }
    vi.spyOn(window, 'open').mockReturnValue(popup)
    renderWithRouter(<PaymentSuccess />, {
      route: {
        pathname: '/payment-success',
        state: {
          receipt: {
            id: 'RCPT-123',
            invoiceNumber: 'CO/2026-27/00123',
            customerName: 'Sample Customer',
            vehicleNumber: 'DL01AB1234',
            challans: [{ challanNumber: 'CH-123', amount: 500 }],
            subtotal: 500,
            serviceFee: 100,
            gstAmount: 18,
            totalAmount: 618,
            razorpayPaymentId: 'pay_123',
            paymentMode: 'UPI',
            status: 'SUCCESS',
            paidAt: '2026-11-29T10:00:00.000Z'
          }
        }
      },
      path: '/payment-success'
    })

    await user.click(screen.getByRole('button', { name: 'Download Payment Slip' }))

    const printedHTML = popup.document.write.mock.calls[0][0]
    expect(printedHTML).toContain('CO/2026-27/00123')
    expect(printedHTML).toContain('/logo-emblem.svg')
    expect(printedHTML).toContain('Traffic Challan Amount (1 challan)')
    expect(printedHTML).toContain('Legal / Service Fee</td><td>₹100.00')
    expect(printedHTML).toContain('GST @ 18% on Legal / Service Fee</td><td>₹18.00')
    expect(printedHTML).toContain('₹618.00')
    expect(printedHTML).toContain('pay_123')
  })
})
