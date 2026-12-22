import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { Menu, X, ArrowUpRight, MapPin, Mail, Phone } from 'lucide-react';
import { getMenu, getSettings } from '../lib/api';

const fallback = [{ label: 'Home', url: '/' }, { label: 'Services', url: '/services' }, { label: 'Work', url: '/portfolio' }, { label: 'About', url: '/team' }, { label: 'Insights', url: '/blog' }];
const offices = [
  { country: 'Australia', address: 'Bodmin Court, Truganina, Victoria 3029', phone: '+61 413 948 974', tel: '+61413948974' },
  { country: 'India', address: 'M.N. Orchid, Yelahanka, Bengaluru 560064', phone: '+91 97392 60339', tel: '+919739260339' },
  { country: 'USA', address: 'Ave N, Plymouth, MN 55446', phone: '+61 413 948 974', tel: '+61413948974' },
  { country: 'United Kingdom', address: 'The Hooe, Littlehampton BN17 6PS', phone: '+61 413 948 974', tel: '+61413948974' },
  { country: 'Sweden', address: 'Blommelundsvägen, Upplands Väsby, Stockholm 19456', phone: '+61 413 948 974', tel: '+61413948974' },
];
const socials = [
  { label: 'Facebook', mark: 'f', href: 'https://www.facebook.com/profile.php?id=100063997362380' },
  { label: 'Instagram', mark: '◎', href: 'https://www.instagram.com/austratech_au' },
  { label: 'LinkedIn', mark: 'in', href: 'https://www.linkedin.com/company/austratech-au/' },
  { label: 'YouTube', mark: '▶', href: 'https://www.youtube.com/@Austratech' },
  { label: 'X', mark: '𝕏', href: 'https://x.com/Austratech17441' },
  { label: 'Pinterest', mark: 'p', href: 'https://in.pinterest.com/austratech_au/' },
];

export default function Layout() {
  const [menu, setMenu] = useState(fallback), [settings, setSettings] = useState({}), [open, setOpen] = useState(false);
  useEffect(() => {
    getMenu().then((x) => x?.length && setMenu(x)).catch(() => {});
    getSettings().then(setSettings).catch(() => {});
  }, []);
  const email = settings.email || 'info@austratech.com.au';
  return <>
    <header className="site-header">
      <div className="nav-wrap">
        <Link to="/" className="brand brand-image" aria-label="Austratech home">
          <img src="/images/austratech-logo-light.png" alt="Austratech — Technology, Creativity, Growth" />
        </Link>
        <button className="mobile-toggle" onClick={() => setOpen(!open)} aria-label="Toggle navigation">{open ? <X /> : <Menu />}</button>
        <nav className={open ? 'nav-links is-open' : 'nav-links'}>
          {menu.map((item) => <NavLink key={item.url + item.label} to={item.url} onClick={() => setOpen(false)}>{item.label}</NavLink>)}
          <Link className="nav-cta" to="/contact" onClick={() => setOpen(false)}>Let's talk <ArrowUpRight size={16}/></Link>
        </nav>
      </div>
    </header>
    <main><Outlet /></main>
    <footer className="footer">
      <div className="container footer-top">
        <div className="footer-brand-column">
          <Link to="/" className="footer-logo" aria-label="Austratech home"><img src="/images/austratech-logo-dark-horizontal.png" alt="Austratech — Technology, Creativity, Growth" /></Link>
          <p>{settings.footerText || settings.tagline || 'A digital transformation company connecting data, software and purpose to drive extraordinary outcomes.'}</p>
          <div className="footer-socials" aria-label="Social media">
            {socials.map(({label,href,mark}) => <a key={label} href={href} target="_blank" rel="noreferrer" aria-label={label} title={label}><span aria-hidden="true">{mark}</span></a>)}
          </div>
        </div>
        <div className="footer-links">
          <span>EXPLORE</span>
          <Link to="/team">Who we are</Link><Link to="/services">Services</Link><Link to="/portfolio">Portfolio</Link><Link to="/blog">Blog</Link><Link to="/contact">Work with us</Link>
        </div>
        <div className="footer-contact">
          <span>GET IN TOUCH</span>
          <a href={`mailto:${email}`}><Mail size={15}/>{email}</a>
          <a href={`tel:${settings.phone || '+61413948974'}`}><Phone size={15}/>{settings.phone || '+61 413 948 974'}</a>
          {settings.address && <p><MapPin size={15}/>{settings.address}</p>}
          <Link className="footer-contact-cta" to="/contact">Start a conversation <ArrowUpRight size={15}/></Link>
        </div>
      </div>
      <div className="container office-grid">
        {offices.map((office) => <section className="office-card" key={office.country}>
          <h3>{office.country}</h3><p>{office.address}</p>
          <a href={`mailto:${email}`}>{email}</a>
          <a href={`tel:${office.tel}`}>{office.phone}</a>
        </section>)}
      </div>
      <div className="container footer-bottom">
        <span>© {new Date().getFullYear()} {settings.companyName || 'Austratech'}. All rights reserved.</span>
        <div><Link to="/privacy">Privacy policy</Link><span>Technology · Creativity · Growth</span></div>
      </div>
    </footer>
  </>;
}
