import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import SiteFooter from './SiteFooter'

describe('SiteFooter', () => {
  it('links Contact Support to the support page', () => {
    render(
      <MemoryRouter>
        <SiteFooter />
      </MemoryRouter>
    )

    expect(screen.getByRole('link', { name: 'Contact Support' })).toHaveAttribute('href', '/support')
    expect(screen.getByText(/D-2, Raja Garden, Ring Rd/)).toBeInTheDocument()
    expect(screen.getByText(/New Delhi, Delhi, 110015/)).toBeInTheDocument()
    const facebookLink = screen.getByRole('link', { name: 'Facebook' })
    expect(facebookLink).toHaveAttribute(
      'href',
      'https://www.facebook.com/share/1N2ZZHSKrh/?mibextid=wwXIfr'
    )
    expect(facebookLink.querySelector('svg')).toBeInTheDocument()
    const instagramLink = screen.getByRole('link', { name: 'Instagram' })
    expect(instagramLink).toHaveAttribute(
      'href',
      'https://www.instagram.com/challanone?hvrq=MXFhbXVsbW52bjhkYw=='
    )
    expect(instagramLink.querySelector('svg')).toBeInTheDocument()
  })
})
