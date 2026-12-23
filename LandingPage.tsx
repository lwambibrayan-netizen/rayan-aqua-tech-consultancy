import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight, ArrowUpRight, Activity, CheckCircle2, ChevronDown, Droplets,
  Gauge, Layers3, Mail, MapPinned, Menu, Moon, Network, Ruler, ShieldCheck,
  Sun, Waves, X, MessageCircle, Send, DraftingCompass, Building2, Sprout,
  Mountain, Workflow, FileText, Download, Monitor, RefreshCw, HardDrive, Users, Database
} from 'lucide-react';

type Props = {
  authMode: 'signin' | 'signup' | 'invite';
  setAuthMode: (mode: 'signin' | 'signup' | 'invite') => void;
  authEmail: string;
  setAuthEmail: (value: string) => void;
  authPassword: string;
  setAuthPassword: (value: string) => void;
  authBusy: boolean;
  onSubmitAuth: (event: FormEvent<HTMLFormElement>) => void;
  onGoogleSignIn: () => void;
  errorMessage: string;
  notice: string;
};

function BrandMark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" role="img" aria-label="Rayan AquaTech water engineering emblem">
      <path d="M32 4C24 16 12 27 12 39a20 20 0 0 0 40 0C52 27 40 16 32 4Z" fill="#D9F1FF" stroke="#167BB5" strokeWidth="2.5"/>
      <path d="M17 40c7-5 12-5 19 0s12 5 18 0" stroke="#167BB5" strokeWidth="3" strokeLinecap="round"/>
      <path d="M20 46c7-4 12-4 18 0s10 4 15 1" stroke="#0B426D" strokeWidth="2.3" strokeLinecap="round"/>
      <path d="M21 18h8a6 6 0 0 1 0 12h-8V18Zm8 12 10 10" stroke="#0B426D" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M35 19h5v16M33 19h9M37 35v-5" stroke="#0B426D" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M39 31h8v5h-8M47 33.5h5M49.5 31v5" stroke="#0B426D" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M23 35h-5v5" stroke="#0B426D" strokeWidth="2.2" strokeLinecap="round"/>
      <path d="M29 27h8" stroke="#167BB5" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  );
}

const services = [
  { icon: Droplets, title: 'Water supply & distribution', copy: 'Source-to-network planning, transmission mains, distribution systems, pumping and service connections.' },
  { icon: Building2, title: 'Storage & dam engineering', copy: 'Reservoirs, elevated tanks, storage planning, dam-related water infrastructure and system balancing.' },
  { icon: Mountain, title: 'Borehole & groundwater', copy: 'Groundwater development planning, borehole systems, pump selection and abstraction layouts.' },
  { icon: Sprout, title: 'Irrigation engineering', copy: 'Irrigation networks, crop-water planning, field distribution, storage and scheduling.' },
  { icon: Waves, title: 'Wastewater, sewerage & sanitation', copy: 'Wastewater collection, sewer networks, sanitation infrastructure and system assessment.' },
  { icon: Workflow, title: 'Stormwater & flood control', copy: 'Drainage design, runoff conveyance, flood mitigation and stormwater infrastructure.' },
  { icon: MapPinned, title: 'GIS, surveying & mapping', copy: 'Infrastructure mapping, spatial analysis, route planning, terrain context and engineering profiles.' },
  { icon: Gauge, title: 'Hydraulic modelling, CAD & reports', copy: 'EPANET modelling, network calculations, technical drawings, BOQs, feasibility and project reports.' },
  { icon: Layers3, title: 'Industrial & specialised water', copy: 'Specialised water systems, process-water infrastructure and engineering support for industrial projects.' },
];

export default function LandingPage(props: Props) {
  const [demand, setDemand] = useState(18);
  const [dark, setDark] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [contact, setContact] = useState({ name: '', email: '', service: 'Water supply & storage', message: '' });
  const [contactMethod, setContactMethod] = useState<'whatsapp' | 'email'>('whatsapp');
  const [stableRelease, setStableRelease] = useState<{ version: string; url: string; size: number; notes: string } | null>(null);
  const [previewRelease, setPreviewRelease] = useState<{ version: string; url: string; size: number; notes: string } | null>(null);
  const [releaseLoading, setReleaseLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const repoBase = 'https://raw.githubusercontent.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy/feature/windows-desktop-offline-foundation/desktop/release/';
    const readRelease = async (file: string, channel: 'stable' | 'preview') => {
      try {
        const response = await fetch(repoBase + file, { cache: 'no-store' });
        if (!response.ok) return null;
        const envelope = await response.json();
        if (!envelope?.payload || !envelope?.signature || !envelope?.keyId || envelope.keyId === 'pending') return null;
        const payload = JSON.parse(window.atob(envelope.payload));
        const trustedReleasePrefix = 'https://github.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy/releases/download/';
        if (payload?.channel !== channel || payload?.platform !== 'windows-x64' || payload?.available !== true) return null;
        if (typeof payload.artifactUrl !== 'string' || !payload.artifactUrl.startsWith(trustedReleasePrefix)) return null;
        if (typeof payload.version !== 'string' || !payload.version) return null;
        return {
          version: payload.version,
          url: payload.artifactUrl,
          size: Number(payload.size) || 0,
          notes: typeof payload.releaseNotes === 'string' ? payload.releaseNotes : '',
        };
      } catch {
        return null;
      }
    };
    const loadReleases = async () => {
      const [stable, preview] = await Promise.all([
        readRelease('latest-windows-x64-stable.json', 'stable'),
        readRelease('latest-windows-x64.json', 'preview'),
      ]);
      if (!active) return;
      setStableRelease(stable);
      setPreviewRelease(preview);
      setReleaseLoading(false);
    };
    void loadReleases();
    return () => { active = false; };
  }, []);

  const hydraulic = useMemo(() => {
    const q = demand / 1000;
    const diameter = 0.16;
    const length = 1200;
    const c = 140;
    const velocity = (4 * q) / (Math.PI * diameter * diameter);
    const headloss = (10.67 * length * Math.pow(q, 1.852)) / (Math.pow(c, 1.852) * Math.pow(diameter, 4.871));
    const pressure = Math.max(0, 42 - headloss);
    const velocityOk = velocity >= 0.3 && velocity <= 1.5;
    const pressureOk = pressure >= 15;
    return { velocity, pressure, headloss, compliant: velocityOk && pressureOk, velocityOk, pressureOk };
  }, [demand]);

  const sendContact = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = [
      'Rayan AquaTech Consultancy enquiry',
      'Name: ' + contact.name,
      'Email: ' + contact.email,
      'Service: ' + contact.service,
      'Project details: ' + contact.message,
    ].join('\n');
    if (contactMethod === 'whatsapp') {
      window.open('https://wa.me/254716450981?text=' + encodeURIComponent(body), '_blank', 'noopener,noreferrer');
    } else {
      window.location.href = 'mailto:rayanaquatech@gmail.com?subject=' + encodeURIComponent('Engineering consultation enquiry') + '&body=' + encodeURIComponent(body);
    }
  };

  return (
    <main className={dark ? 'ra-site ra-dark' : 'ra-site'} id="top">
      <header className="ra-header">
        <a className="ra-brand" href="#top" aria-label="Rayan AquaTech home">
          <BrandMark size={48} />
          <span><strong>Rayan AquaTech</strong><small>TECH CONSULTANCY</small></span>
        </a>
        <nav className={mobileMenu ? 'ra-nav ra-nav-open' : 'ra-nav'} aria-label="Main navigation">
          <a href="#product" onClick={() => setMobileMenu(false)}>RayanAqua Tool</a>
          <a href="#services" onClick={() => setMobileMenu(false)}>Services</a>
          <a href="#contact" onClick={() => setMobileMenu(false)}>Contact</a>
        </nav>
        <div className="ra-header-actions">
          <button className="ra-theme-toggle" onClick={() => setDark(!dark)} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>{dark ? <Sun size={18}/> : <Moon size={18}/>}</button>
          <a className="ra-header-cta" href="#contact">Book a consultation <ArrowUpRight size={16}/></a>
          <button className="ra-menu-toggle" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle menu">{mobileMenu ? <X/> : <Menu/>}</button>
        </div>
      </header>

      <section className="ra-hero">
        <div className="ra-hero-copy">
          <span className="ra-eyebrow"><span/> WATER · INFRASTRUCTURE · DIGITAL ENGINEERING</span>
          <h1>Integrated water engineering and <em>digital infrastructure</em> solutions.</h1>
          <p>We bring engineering consultancy and connected digital tools together to plan, design and analyse water infrastructure with clarity.</p>
          <div className="ra-hero-buttons">
            <a className="ra-button ra-button-primary" href="#product">Explore RayanAqua Tool <ArrowRight size={17}/></a>
            <a className="ra-button ra-button-outline" href="#contact">Book a Consultation</a>
          </div>
          <div className="ra-tagline">DESIGN <i/> ANALYSE <i/> INNOVATE <i/> SUSTAIN</div>
          <div className="ra-hero-foot"><span><ShieldCheck size={16}/> Project-centred engineering</span><span><Activity size={16}/> Data-informed design</span></div>
        </div>
        <div className="ra-hero-art" aria-label="Illustration of a water network and engineering infrastructure">
          <div className="ra-orbit ra-orbit-one"/><div className="ra-orbit ra-orbit-two"/>
          <div className="ra-art-label ra-label-top"><span className="ra-live-dot"/> NETWORK CONCEPT</div>
          <svg className="ra-network-art" viewBox="0 0 600 440" fill="none" role="img" aria-label="Water reservoir and connected pipe network illustration">
            <defs><linearGradient id="raTank" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#D9F1FF"/><stop offset="1" stopColor="#75BDE4"/></linearGradient><linearGradient id="raPipe" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#48A8D8"/><stop offset="1" stopColor="#0B4C79"/></linearGradient></defs>
            <path d="M65 328H535" stroke="#9CC5D9" strokeWidth="2" strokeDasharray="5 8"/>
            <path d="M88 327V280H225V327M225 280H355V327M355 327V256H510V327" stroke="url(#raPipe)" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="M88 280H225V327M225 280H355" stroke="#B9E7F8" strokeWidth="3" strokeLinecap="round"/>
            <path d="M225 280V216H355V280" stroke="#167BB5" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="M286 216V185" stroke="#167BB5" strokeWidth="7" strokeLinecap="round"/>
            <path d="M268 185H304L299 153H273L268 185Z" fill="url(#raTank)" stroke="#0B426D" strokeWidth="3"/>
            <path d="M274 161H298" stroke="#167BB5" strokeWidth="3"/>
            <path d="M281 153V139H291V153" stroke="#0B426D" strokeWidth="3"/>
            <path d="M355 256V190H445V256" stroke="#167BB5" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="M410 190V150" stroke="#167BB5" strokeWidth="7" strokeLinecap="round"/>
            <path d="M392 150H428L423 120H397L392 150Z" fill="url(#raTank)" stroke="#0B426D" strokeWidth="3"/>
            <path d="M398 128H422" stroke="#167BB5" strokeWidth="3"/>
            <circle cx="88" cy="280" r="16" fill="#fff" stroke="#167BB5" strokeWidth="5"/><circle cx="225" cy="280" r="16" fill="#fff" stroke="#167BB5" strokeWidth="5"/><circle cx="355" cy="256" r="16" fill="#fff" stroke="#167BB5" strokeWidth="5"/><circle cx="510" cy="256" r="16" fill="#fff" stroke="#167BB5" strokeWidth="5"/>
            <path d="M218 273L232 287M232 273L218 287" stroke="#0B426D" strokeWidth="3" strokeLinecap="round"/>
            <path d="M348 249L362 263M362 249L348 263" stroke="#0B426D" strokeWidth="3" strokeLinecap="round"/>
            <path d="M70 327V348M50 348H90M490 327V348M470 348H530" stroke="#0B426D" strokeWidth="4" strokeLinecap="round"/>
            <path d="M105 280H205M240 280H340M370 256H495" stroke="#DDF5FF" strokeWidth="2" strokeDasharray="9 8"/>
            <path d="M130 267l10 13-10 13M285 267l10 13-10 13M430 243l10 13-10 13" stroke="#167BB5" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="M286 216V185M410 190V150" stroke="#0B426D" strokeWidth="2" strokeDasharray="4 5"/>
            <path d="M66 371H534" stroke="#B5D3E0" strokeWidth="2"/>
            <circle cx="88" cy="280" r="28" stroke="#73BDE0" strokeOpacity=".35" strokeWidth="2"/><circle cx="510" cy="256" r="28" stroke="#73BDE0" strokeOpacity=".35" strokeWidth="2"/>
          </svg>
          <div className="ra-art-label ra-label-bottom"><span className="ra-pulse"/> CONNECTED WATER SYSTEMS <b>01 — 06</b></div>
          <div className="ra-float-card"><span className="ra-float-icon"><Gauge size={18}/></span><span><small>HYDRAULIC DESIGN</small><strong>Pressure · Flow · Velocity</strong></span></div>
        </div>
      </section>

      <section className="ra-platform" id="platform">
        <div className="ra-section-intro">
          <span className="ra-eyebrow">THE DIGITAL ENGINEERING PLATFORM</span>
          <h2>Engineering decisions, connected.</h2>
          <p>A preview of the project workspace that brings hydraulic analysis, spatial context and technical drafting into one workflow.</p>
        </div>
        <div className="ra-workspace">
          <div className="ra-workspace-top"><div className="ra-window-dots"><i/><i/><i/></div><span>RAYANAQUA / HYDRAULIC CONCEPT</span><span className="ra-workspace-status"><b/> INTERACTIVE CONCEPT</span></div>
          <div className="ra-workspace-body">
            <aside className="ra-workspace-side"><strong>NETWORK</strong><span className="ra-side-active"><Network size={15}/> Distribution model</span><span><Droplets size={15}/> Reservoir R-01</span><span><Activity size={15}/> Junction J-12</span><span><Workflow size={15}/> Pipe P-104</span><div className="ra-side-legend"><strong>PRESSURE KEY</strong><i/> 15–30 m <i/> 30–45 m <i/> 45+ m</div></aside>
            <div className="ra-model-area">
              <div className="ra-model-heading"><span><small>PROJECT MODEL</small><strong>Water distribution network</strong></span><span className="ra-model-units">SI UNITS · METRES</span></div>
              <svg viewBox="0 0 650 300" className="ra-model-svg" role="img" aria-label="Schematic water distribution pipe network with nodes and pressure labels">
                <defs><pattern id="raGrid" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M26 0H0V26" fill="none" stroke="#dbe8ee" strokeWidth="1"/></pattern></defs>
                <rect width="650" height="300" fill="url(#raGrid)"/>
                <path d="M80 80H255V150H420V75H560M255 150V235H420V150H560M80 80V235H255" stroke="#1685B9" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
                <path d="M80 80H255V150H420V75H560M255 150V235H420V150H560M80 80V235H255" stroke="#DDF5FF" strokeWidth="2" strokeDasharray="8 10" fill="none"/>
                <g fill="#fff" stroke="#0B5C8B" strokeWidth="4"><circle cx="80" cy="80" r="12"/><circle cx="255" cy="80" r="10"/><circle cx="255" cy="150" r="12"/><circle cx="420" cy="150" r="12"/><circle cx="420" cy="75" r="10"/><circle cx="560" cy="75" r="12"/><circle cx="80" cy="235" r="10"/><circle cx="255" cy="235" r="10"/><circle cx="420" cy="235" r="10"/><circle cx="560" cy="150" r="10"/></g>
                <g fill="#16435D" fontSize="11" fontWeight="700"><text x="55" y="55">R-01</text><text x="230" y="58">J-04</text><text x="229" y="132">J-12</text><text x="394" y="132">J-18</text><text x="394" y="52">J-21</text><text x="536" y="51">T-02</text><text x="536" y="130">J-25</text></g>
                <g fill="#39758F" fontSize="10"><text x="125" y="69">P-101</text><text x="286" y="138">P-104</text><text x="442" y="65">P-108</text><text x="285" y="225">P-110</text></g>
                <g><rect x="94" y="91" width="70" height="23" rx="6" fill="#E5F4FB"/><text x="129" y="106" textAnchor="middle" fill="#0B5C8B" fontSize="10" fontWeight="700">{hydraulic.pressure.toFixed(1)} m</text><rect x="434" y="164" width="70" height="23" rx="6" fill="#E5F4FB"/><text x="469" y="179" textAnchor="middle" fill="#0B5C8B" fontSize="10" fontWeight="700">{Math.max(0, hydraulic.pressure - 2.4).toFixed(1)} m</text></g>
              </svg>
              <div className="ra-model-legend"><span><i className="ra-legend-pipe"/> Pipe</span><span><i className="ra-legend-node"/> Junction</span><span><i className="ra-legend-tank"/> Storage</span><small>Illustrative network · not a project simulation</small></div>
            </div>
          </div>
          <div className="ra-analysis">
            <div className="ra-demand-control"><div className="ra-control-title"><span><small>DEMAND SCENARIO</small><strong>System demand</strong></span><b>{demand} L/s</b></div><input aria-label="Adjust network demand" type="range" min="4" max="34" step="1" value={demand} onChange={e => setDemand(Number(e.target.value))}/><div className="ra-range-labels"><span>4 L/s · Low</span><span>34 L/s · Peak</span></div></div>
            <div className="ra-metric"><small>EST. RESIDUAL PRESSURE</small><strong>{hydraulic.pressure.toFixed(1)} <em>m</em></strong><span className={hydraulic.pressureOk ? 'ra-metric-good' : 'ra-metric-warn'}>{hydraulic.pressureOk ? 'Within preview range' : 'Below 15 m guide'}</span></div>
            <div className="ra-metric"><small>PIPE VELOCITY</small><strong>{hydraulic.velocity.toFixed(2)} <em>m/s</em></strong><span className={hydraulic.velocityOk ? 'ra-metric-good' : 'ra-metric-warn'}>{hydraulic.velocityOk ? 'Within 0.3–1.5 m/s guide' : hydraulic.velocity < 0.3 ? 'Below 0.3 m/s guide' : 'Above 1.5 m/s guide'}</span></div>
            <div className="ra-compliance"><span className={hydraulic.compliant ? 'ra-compliance-icon ok' : 'ra-compliance-icon warn'}>{hydraulic.compliant ? <CheckCircle2 size={20}/> : <Activity size={20}/>}</span><span><small>DESIGN CHECK</small><strong>{hydraulic.compliant ? 'Within preview limits' : 'Review required'}</strong></span></div>
          </div>
          <p className="ra-preview-note">Interactive concept preview using a simplified single-pipe Hazen–Williams estimate. Values are illustrative, not a validated EPANET project result or final design approval.</p>
        </div>
        <div className="ra-platform-points">
          <article><span><Gauge size={20}/></span><div><strong>Hydraulic modelling</strong><p>Flows, pressure, velocity and network performance.</p></div></article>
          <article><span><MapPinned size={20}/></span><div><strong>GIS & elevation-aware design</strong><p>Spatial routes, terrain context and ground profiles.</p></div></article>
          <article><span><DraftingCompass size={20}/></span><div><strong>CAD & engineering reports</strong><p>Technical drafting, quantities and project documentation.</p></div></article>
        </div>
        <div className="ra-tool-access" id="workspace-access"><div><span className="ra-eyebrow">ENGINEER WORKSPACE</span><h3>Ready to work on a project?</h3><p>Sign in to open your private engineering workspace.</p></div><a className="ra-button ra-button-primary" href="#workspace-login">Open Engineering Tool <ArrowRight size={17}/></a></div>
      </section>

      <section className="ra-product" id="product">
        <div className="ra-section-intro ra-product-intro">
          <span className="ra-eyebrow">THE RAYANAQUA TOOL · WINDOWS DESKTOP PRODUCT</span>
          <h2>Water engineering tools, connected in one workspace.</h2>
          <p>RayanAqua Tool brings drafting, hydraulic modelling, GIS and irrigation planning into a project-centred desktop environment built for practical engineering work.</p>
        </div>
        <div className="ra-product-layout">
          <div className="ra-product-modules">
            <article className="ra-product-module"><span><DraftingCompass size={21}/></span><div><strong>AquaCAD</strong><p>Water-network drafting, engineering objects, dimensions, layouts and drawing workflows.</p></div></article>
            <article className="ra-product-module"><span><MapPinned size={21}/></span><div><strong>GIS workspace</strong><p>Spatial data, mapping, terrain context, route planning and engineering layers.</p></div></article>
            <article className="ra-product-module"><span><Gauge size={21}/></span><div><strong>EPANET hydraulics</strong><p>Network simulation, pressure, flow, velocity, calibration and engineering reports.</p></div></article>
            <article className="ra-product-module"><span><Sprout size={21}/></span><div><strong>AquaIrrigation</strong><p>Crop selection, crop-water demand and irrigation planning workflows.</p></div></article>
            <article className="ra-product-module"><span><HardDrive size={21}/></span><div><strong>Offline-first projects</strong><p>Create and work on local projects, save calculations and recover backed-up data.</p></div></article>
            <article className="ra-product-module"><span><Users size={21}/></span><div><strong>Project collaboration</strong><p>Private project workspaces, team roles and controlled online synchronisation.</p></div></article>
          </div>
          <aside className="ra-release-card">
            <div className="ra-release-top"><span className="ra-product-kicker"><Monitor size={15}/> WINDOWS DESKTOP</span><span className={stableRelease ? 'ra-release-channel stable' : 'ra-release-channel preview'}>{stableRelease ? 'STABLE RELEASE' : 'DEVELOPMENT PREVIEW'}</span></div>
            <div className="ra-release-brand"><span><Waves size={22}/></span><div><small>RAYAN AQUATECH PRODUCT</small><h3>RayanAqua Tool</h3></div></div>
            <p className="ra-release-description">A Windows x64 engineering workspace with the desktop application, local GIS runtime and offline installation support.</p>
            <div className="ra-release-version"><strong>{stableRelease?.version || previewRelease?.version || '0.1.1'}</strong><span>Windows x64 · ZIP install package</span></div>
            <a className="ra-button ra-button-primary ra-release-download" href={stableRelease?.url || previewRelease?.url || 'https://github.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy/releases/download/rayanaqua-desktop-preview-v0.1.1/RayanAqua-Windows-x64.zip'} target="_blank" rel="noreferrer"><Download size={17}/>{stableRelease ? 'Download stable version' : 'Download Windows preview'} <ArrowUpRight size={16}/></a>
            <small className="ra-release-size">{releaseLoading ? 'Checking the latest signed release channel…' : stableRelease ? 'Latest approved stable package' : previewRelease ? 'Preview package for evaluation and testing' : 'Latest verified development preview' }{(stableRelease || previewRelease)?.size ? ' · ' + (((stableRelease || previewRelease)!.size / 1_000_000_000).toFixed(2)) + ' GB' : ''}</small>
            {!stableRelease && <p className="ra-release-preview-note">The stable public release will appear here after final acceptance and approval. The current download is a development preview.</p>}
            <div className="ra-release-divider"/>
            <div className="ra-release-instructions"><strong>Installation</strong><span>Extract the ZIP package and run <b>install.cmd</b>. The bundle includes the offline WebView2 installer and PyQGIS runtime.</span></div>
          </aside>
        </div>
        <div className="ra-product-updates">
          <article><span><RefreshCw size={19}/></span><div><strong>The website download updates automatically</strong><p>The download card reads the latest approved release manifest, so a newly published stable version appears here without rebuilding the website.</p></div></article>
          <article><span><Database size={19}/></span><div><strong>Existing clients receive in-app update notices</strong><p>Installed copies check the signed update channel and notify engineers when an approved update is available. Clients remain in control of installing it.</p></div></article>
        </div>
      </section>

      <section className="ra-services" id="services">
        <div className="ra-section-intro"><span className="ra-eyebrow">CONSULTANCY SERVICES</span><h2>Water infrastructure, from source to system.</h2><p>Practical engineering support for planning, design, analysis and project development.</p></div>
        <div className="ra-services-grid">{services.map((service, index) => { const Icon = service.icon; return <article className="ra-service-card" key={service.title}><span className="ra-service-icon"><Icon size={22}/></span><small>0{index + 1}</small><h3>{service.title}</h3><p>{service.copy}</p><a href="#contact" aria-label={'Enquire about ' + service.title}>Discuss this service <ArrowUpRight size={15}/></a></article>; })}</div>
      </section>

      <section className="ra-contact" id="contact">
        <div className="ra-contact-copy"><span className="ra-eyebrow">START A CONVERSATION</span><h2>Let’s plan your next water project.</h2><p>Tell us what you are planning, where the project is located and what support you need. We’ll follow up to discuss the next steps.</p>
          <div className="ra-direct-links"><a href="mailto:rayanaquatech@gmail.com"><span><Mail size={19}/></span><div><small>EMAIL</small><strong>rayanaquatech@gmail.com</strong></div><ArrowUpRight size={16}/></a><a href="https://wa.me/254716450981" target="_blank" rel="noreferrer"><span><MessageCircle size={19}/></span><div><small>WHATSAPP</small><strong>+254 716 450 981</strong></div><ArrowUpRight size={16}/></a></div>
        </div>
        <form className="ra-contact-form" onSubmit={sendContact}><div className="ra-form-heading"><strong>Project enquiry</strong><span>We usually respond as soon as possible.</span></div><label>Your name<input required value={contact.name} onChange={e => setContact({...contact, name:e.target.value})} placeholder="Full name"/></label><label>Email address<input required type="email" value={contact.email} onChange={e => setContact({...contact, email:e.target.value})} placeholder="you@example.com"/></label><label>Service required<select value={contact.service} onChange={e => setContact({...contact, service:e.target.value})}>{services.map(s => <option key={s.title}>{s.title}</option>)}</select></label><label>Project details<textarea required rows={4} value={contact.message} onChange={e => setContact({...contact, message:e.target.value})} placeholder="Briefly describe your project, location and requirements…"/></label><div className="ra-send-row"><div className="ra-send-choice"><button type="button" className={contactMethod === 'whatsapp' ? 'selected' : ''} onClick={() => setContactMethod('whatsapp')}><MessageCircle size={15}/> WhatsApp</button><button type="button" className={contactMethod === 'email' ? 'selected' : ''} onClick={() => setContactMethod('email')}><Mail size={15}/> Email</button></div><button className="ra-button ra-button-primary" type="submit">Send enquiry <Send size={16}/></button></div><small className="ra-form-note">Your message opens in your selected app so you can review and send it.</small></form>
      </section>

      <footer className="ra-footer"><a className="ra-brand" href="#top"><BrandMark size={40}/><span><strong>Rayan AquaTech</strong><small>TECH CONSULTANCY</small></span></a><span>Design · Analyse · Innovate · Sustain</span><span>© {new Date().getFullYear()} Rayan AquaTech Consultancy</span></footer>

      <a className="ra-whatsapp-float" href="https://wa.me/254716450981" target="_blank" rel="noreferrer" aria-label="Chat with Rayan AquaTech on WhatsApp"><MessageCircle size={25}/></a>

      <div className="ra-login-overlay" id="workspace-login">
        <div className="ra-login-card"><a className="ra-login-close" href="#top" aria-label="Close sign in"><X size={20}/></a><BrandMark size={46}/><span className="ra-eyebrow">PRIVATE ENGINEER ACCESS</span><h2>{props.authMode === 'invite' ? 'Set up your account.' : props.authMode === 'signin' ? 'Welcome back.' : 'Create your workspace.'}</h2><p>{props.authMode === 'invite' ? 'You have been invited to collaborate on a RayanAqua project. Create a password to accept the invitation and open the project.' : props.authMode === 'signin' ? 'Sign in to continue to your projects and engineering tools.' : 'Register an engineer account to start a private project workspace.'}</p>
          <form onSubmit={props.onSubmitAuth}>{props.authMode === 'invite' ? <label>Invited email<input type="email" autoComplete="email" required value={props.authEmail} readOnly/></label> : <label>Email address<input type="email" autoComplete="email" required value={props.authEmail} onChange={e => props.setAuthEmail(e.target.value)} placeholder="engineer@company.com"/></label>}<label>{props.authMode === 'invite' ? 'Create password' : 'Password'}<input type="password" autoComplete={props.authMode === 'signin' ? 'current-password' : 'new-password'} minLength={8} required value={props.authPassword} onChange={e => props.setAuthPassword(e.target.value)} placeholder="At least 8 characters"/></label><button className="ra-button ra-button-primary ra-login-submit" type="submit" disabled={props.authBusy}>{props.authBusy ? 'Please wait…' : props.authMode === 'invite' ? 'Accept invitation & open project' : props.authMode === 'signup' ? 'Create engineer account' : 'Sign in to workspace'} <ArrowRight size={17}/></button></form>
          {props.authMode !== 'invite' && <><div className="ra-login-switch">{props.authMode === 'signin' ? 'New to Rayan AquaTech? ' : 'Already registered? '}<button onClick={() => props.setAuthMode(props.authMode === 'signin' ? 'signup' : 'signin')}>{props.authMode === 'signin' ? 'Create an account' : 'Sign in'}</button></div><div className="ra-login-divider">OR</div><button className="ra-button ra-button-outline ra-login-submit" onClick={props.onGoogleSignIn}>Continue with Google <ArrowRight size={16}/></button></>}{props.notice && <p className="ra-login-notice">{props.notice}</p>}{props.errorMessage && <p className="ra-login-error">{props.errorMessage}</p>}<small className="ra-login-security"><ShieldCheck size={15}/> Authenticated access · Private project records</small>
        </div>
      </div>
    </main>
  );
}
