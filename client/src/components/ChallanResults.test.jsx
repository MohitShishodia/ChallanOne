import { render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import ChallanResults from './ChallanResults'

const challan = {
  id: 'UP123456789',
  noticeId: 'UP123456789',
  offenceDetails: 'Speed Limit Exceeded',
  amount: 500,
  status: 'PENDING',
  date: '29 Oct 2024',
  time: '08:51',
  location: 'Yamuna Expressway',
  displayType: 'E-Challan',
}

function renderChallanResults(challans = [challan]) {
  function InteractiveResults() {
    const [filters, setFilters] = useState({ activeTab: 'all' })
    return (
      <ChallanResults
        data={{
          vehicle: { number: 'UP32AB1234' },
          challans,
        }}
        selectedChallans={[]}
        onToggleChallan={vi.fn()}
        onSelectAllPending={vi.fn()}
        onDeselectAll={vi.fn()}
        onPay={vi.fn()}
        onBack={vi.fn()}
        paymentLoading={false}
        filters={filters}
        onFiltersChange={setFilters}
      />
    )
  }

  return render(<InteractiveResults />)
}

describe('ChallanResults', () => {
  it('renders challan results as compact cards with location and state', () => {
    const { container } = renderChallanResults()

    expect(screen.getByText('Speed Limit Exceeded')).toBeInTheDocument()
    expect(screen.getByText('Challan No:')).toBeInTheDocument()
    expect(screen.getByText('UP123456789')).toBeInTheDocument()
    expect(screen.getByText('UP')).toBeInTheDocument()
    expect(screen.getByText('Yamuna Expressway')).toBeInTheDocument()
    expect(container.querySelectorAll('.challan-result-card')).toHaveLength(1)
    expect(container.querySelector('.challan-violation-icon')).toHaveClass('h-12', 'w-12')
    expect(container.querySelector('.challan-violation-icon svg')).toHaveClass('h-6', 'w-6')
  })

  it('preserves external paid status and prevents paying a settled challan again', () => {
    renderChallanResults([{ ...challan, status: 'PAID' }])

    expect(screen.getAllByText('Paid').length).toBeGreaterThan(0)
    expect(screen.queryByText('Pay Now →')).not.toBeInTheDocument()
  })

  it('filters to pending e-challans payable online', async () => {
    const user = userEvent.setup()
    renderChallanResults([
      { ...challan, id: 'ONLINE-PENDING', noticeId: 'ONLINE-PENDING', challanType: 'ONLINE' },
      { ...challan, id: 'ONLINE-PAID', noticeId: 'ONLINE-PAID', challanType: 'ONLINE', status: 'PAID' },
      { ...challan, id: 'COURT-PENDING', noticeId: 'COURT-PENDING', isCourtChallan: true },
      { ...challan, id: 'OFFLINE-PENDING', noticeId: 'OFFLINE-PENDING', challanType: 'OFFLINE', displayType: 'Physical Challan' },
    ])

    await user.click(screen.getByRole('button', { name: /Online Payable/ }))

    expect(screen.getByText('ONLINE-PENDING')).toBeInTheDocument()
    expect(screen.queryByText('ONLINE-PAID')).not.toBeInTheDocument()
    expect(screen.queryByText('COURT-PENDING')).not.toBeInTheDocument()
    expect(screen.queryByText('OFFLINE-PENDING')).not.toBeInTheDocument()
  })
})
