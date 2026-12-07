import { Link, useLocation } from 'react-router-dom'
import BrandLogo from './BrandLogo'
import { WHATSAPP } from '../constants/brand'

const HIDDEN_PATHS = ['/login']

export default function SiteFooter() {
  const { pathname } = useLocation()
  if (HIDDEN_PATHS.includes(pathname)) return null

  return (
    <footer className="site-footer">
      <div className="container-main">
        <div className="grid sm:grid-cols-2 lg:grid-cols-[1.4fr_0.9fr_1.1fr_1fr_1fr] gap-6 md:gap-8 mb-6 md:mb-10">
          <div>
            <div className="mb-4">
              <BrandLogo linkTo="/" size="sm" variant="light" />
            </div>
            <p className="text-[13px] text-slate-400 leading-relaxed">
              India's most trusted platform for checking traffic challans and vehicle registration details.
            </p>
            <div className="mt-4 flex items-center gap-3">
              <a
                href="https://www.facebook.com/share/1N2ZZHSKrh/?mibextid=wwXIfr"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="inline-flex items-center gap-2 text-[13px] text-slate-400 transition-colors hover:text-white"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M13.5 21v-8h2.7l.4-3.1h-3.1v-2c0-.9.3-1.5 1.6-1.5h1.7V3.6c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.1H7.3V13h2.8v8h3.4z" />
                </svg>
                Facebook
              </a>
              <a
                href="https://www.instagram.com/challanone?hvrq=MXFhbXVsbW52bjhkYw=="
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="inline-flex items-center gap-2 text-[13px] text-slate-400 transition-colors hover:text-white"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.8" r="0.8" fill="currentColor" stroke="none" />
                </svg>
                Instagram
              </a>
            </div>
          </div>
          <div>
            <h4 className="text-[13px] font-semibold text-white tracking-wider uppercase mb-4">Quick Links</h4>
            <div className="space-y-2.5">
              <Link to="/pay-challan" className="block text-[14px]">Check Challan</Link>
              <Link to="/rc-details" className="block text-[14px]">RC Details</Link>
              <Link to="/service-history" className="block text-[14px]">Service History</Link>
              <Link to="/about" className="block text-[14px]">About Us</Link>
            </div>
          </div>
          <div>
            <h4 className="text-[13px] font-semibold text-white tracking-wider uppercase mb-4">Support</h4>
            <div className="space-y-2.5">
              <Link to="/support" className="block text-[14px]">Help Center</Link>
              <Link to="/support" className="block text-[14px]">Contact Support</Link>
              <a href="mailto:support@challanone.com" className="block text-[14px]">support@challanone.com</a>
              <a href={`tel:+${WHATSAPP.number}`} className="block text-[14px]">{WHATSAPP.display}</a>
            </div>
          </div>
          <div>
            <h4 className="text-[13px] font-semibold text-white tracking-wider uppercase mb-4">Office</h4>
            <p className="text-[14px] leading-relaxed">
              D-2, Raja Garden, Ring Rd,<br />New Delhi, Delhi, 110015
            </p>
          </div>
          <div>
            <h4 className="text-[13px] font-semibold text-white tracking-wider uppercase mb-4">Legal</h4>
            <div className="space-y-2.5">
              <Link to="/privacy" className="block text-[14px]">Privacy Policy</Link>
              <Link to="/terms" className="block text-[14px]">Terms &amp; Conditions</Link>
            </div>
          </div>
        </div>
        <div className="border-t border-slate-800 pt-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-[13px]">
          <span>© {new Date().getFullYear()} ChallanOne. All rights reserved.</span>
          <span className="flex items-center gap-4">
            <Link to="/privacy" className="hover:text-white transition-colors">Privacy Policy</Link>
            <span className="text-slate-700">·</span>
            <Link to="/terms" className="hover:text-white transition-colors">Terms &amp; Conditions</Link>
          </span>
        </div>
      </div>
    </footer>
  )
}
