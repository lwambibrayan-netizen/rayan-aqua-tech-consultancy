import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Activity, ArrowRight, ArrowUpRight, Box, Calculator, CheckCircle2, Download, Droplets, FileText, Gauge, Layers3, Mail, MapPinned, Menu, MessageCircle, ShieldCheck, Sprout, Waves, X } from 'lucide-react';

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

const phone = '254716450981';
const email = 'rayanaquatech@gmail.com';
const releaseBase = 'https://raw.githubusercontent.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy/feature/windows-desktop-offline-foundation/desktop/release/';
const releasePrefix = 'https://github.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy/releases/download/';

const services = [
  ['Water Resources Assessment', 'Water-demand assessment, water-resource evaluation, supply planning and feasibility studies.', 'https://commons.wikimedia.org/wiki/Special:FilePath/Measuring_Boise_River_Streamflow_with_an_ADCP.jpg?width=800'],
  ['Water Supply System Design', 'Distribution networks, transmission pipelines, storage systems and pumping arrangements.', 'https://commons.wikimedia.org/wiki/Special:FilePath/Installation_of_water_pipeline%2C_Swinley_Forest_-_geograph.org.uk_-_729342.jpg?width=800'],
  ['Pumping and Mechanical Systems', 'Pump selection, pump-system analysis, pipeline hydraulics and mechanical system planning.', 'https://commons.wikimedia.org/wiki/Special:FilePath/Water_Pumping_Station_-_geograph.org.uk_-_970579.jpg?width=800'],
  ['GIS and Spatial Engineering', 'Infrastructure mapping, spatial data management, GIS analysis and engineering mapping.', 'https://commons.wikimedia.org/wiki/Special:FilePath/Surveyor_on_site.jpg?width=800'],
  ['CAD and Engineering Drafting', 'Technical drawings, infrastructure layouts, engineering plans and design documentation.', 'https://images.pexels.com/photos/6282077/pexels-photo-6282077.jpeg?auto=compress&cs=tinysrgb&w=800'],
  ['Cost Estimation and BOQs', 'Bills of quantities, material schedules, cost estimates and technical specifications.', 'https://images.pexels.com/photos/5324968/pexels-photo-5324968.jpeg?auto=compress&cs=tinysrgb&w=800'],
  ['Project Planning and Documentation', 'Project documentation, engineering reports, implementation planning and technical support.', 'https://images.pexels.com/photos/37198885/pexels-photo-37198885.jpeg?auto=compress&cs=tinysrgb&w=800'],
];
const modules = [
  { icon: Box, name: 'AquaCAD — Engineering Design', detail: 'Create 2D and 3D water-infrastructure drawings, including pipelines, fittings, valves, pumps, tanks and chambers.', image: 'https://commons.wikimedia.org/wiki/Special:FilePath/Smd_d081_tee_joint_at_right_angles.png?width=800', note: 'Sample technical drawing' },
  { icon: MapPinned, name: 'AquaGIS — Geographic Information', detail: 'Import and manage spatial data, map water infrastructure, draw networks and work with geographic coordinates.', image: 'https://commons.wikimedia.org/wiki/Special:FilePath/QGIS_2.0.1-Dufour_-_Basa_de_la_Mora_UTM31_ETRS89_-_Screenshot.png?width=800', note: 'Example GIS interface' },
  { icon: Gauge, name: 'AquaEPANET — Network Analysis', detail: 'Model water distribution networks and analyse pressure, flow, velocity and headloss.', image: 'https://commons.wikimedia.org/wiki/Special:FilePath/EPANETScreenShotEspanol.jpg?width=800', note: 'Example EPANET interface' },
  { icon: Sprout, name: 'AquaIrrigation — Irrigation Design', detail: 'Select crops, estimate crop-water requirements and support irrigation scheduling and distribution design.', image: 'https://commons.wikimedia.org/wiki/Special:FilePath/Irrigation_through_sprinkler.jpg?width=800', note: 'Irrigation systems' },
  { icon: Layers3, name: 'Project Workspace', detail: 'Organise engineering projects and files, manage project information and coordinate team access.', image: 'https://images.pexels.com/photos/3862365/pexels-photo-3862365.jpeg?auto=compress&cs=tinysrgb&w=800', note: 'Project management' },
  { icon: Calculator, name: 'Calculations and Reports', detail: 'Support water-demand, pipeline, pump and tank calculations, calculation records and project reports.', image: 'https://images.pexels.com/photos/3862628/pexels-photo-3862628.jpeg?auto=compress&cs=tinysrgb&w=800', note: 'Engineering documentation' },
];

function Brand() {
  return <a className="v5-brand" href="#home"><span className="v5-mark"><Waves size={25}/></span><span><strong>RayanAqua</strong><small>TECH CONSULTANCY</small></span></a>;
}

export default function ConsultancyWebsite(props: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [contact, setContact] = useState({ name: '', address: '', service: services[0][0], details: '' });
  const [release, setRelease] = useState<{url:string;version:string;channel:'stable'|'preview';size:number}|null>(null);
  const [releaseChecked, setReleaseChecked] = useState(false);

  useEffect(() => {\n    if (props.authMode === 'invite') window.location.hash = 'workspace-login';\n  }, [props.authMode]);\n\n  useEffect(() => {
    let active = true;
    const load = async () => {
      for (const [file, channel] of [['latest-windows-x64-stable.json','stable'], ['latest-windows-x64.json','preview']] as const) {
        try {
          const response = await fetch(releaseBase + file, { cache: 'no-store' });
          if (!response.ok) continue;
          const envelope = await response.json();
          if (!envelope?.payload || !envelope?.signature || !envelope?.keyId || envelope.keyId === 'pending') continue;
          const payload = JSON.parse(window.atob(envelope.payload));
          if (payload?.channel !== channel || payload?.platform !== 'windows-x64' || payload?.available !== true) continue;
          if (typeof payload.artifactUrl !== 'string' || !payload.artifactUrl.startsWith(releasePrefix) || typeof payload.version !== 'string') continue;
          if (active) setRelease({ url: payload.artifactUrl, version: payload.version, channel, size: Number(payload.size) || 0 });
          break;
        } catch { /* Try the next release channel. */ }
      }
      if (active) setReleaseChecked(true);
    };
    void load();
    return () => { active = false; };
  }, []);

  const sendEnquiry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = ['RayanAqua Tech Consultancy enquiry', 'Name: ' + contact.name, 'Project location: ' + contact.address, 'Service: ' + contact.service, 'Project details: ' + contact.details].join('\n');
    window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(body), '_blank', 'noopener,noreferrer');
  };

  return <main className="v5-site" id="home">
    <header className="v5-header"><div className="v5-wrap v5-nav"><Brand/><button className="v5-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle navigation">{menuOpen ? <X/> : <Menu/>}</button><nav className={menuOpen ? 'v5-links open' : 'v5-links'}><a href="#home" onClick={() => setMenuOpen(false)}>Home</a><a href="#services" onClick={() => setMenuOpen(false)}>Services</a><a href="#tool" onClick={() => setMenuOpen(false)}>RayanAqua Tool</a><a href="#contact" onClick={() => setMenuOpen(false)}>Contact</a><a className="v5-nav-cta" href="#contact" onClick={() => setMenuOpen(false)}>Request a consultation <ArrowUpRight size={15}/></a></nav></div></header>

    <section className="v5-hero"><div className="v5-wrap v5-hero-inner"><div className="v5-hero-copy"><span className="v5-eyebrow"><i/> WATER · INFRASTRUCTURE · DIGITAL ENGINEERING</span><h1>Engineering Water Solutions Through <em>Technology, Innovation and Expertise.</em></h1><p>RayanAqua Tech Consultancy provides water engineering, infrastructure planning, design and technical consultancy.</p><div className="v5-actions"><a className="v5-button" href="#services">Our services <ArrowRight size={17}/></a><a className="v5-button v5-button-outline" href="#tool">Explore RayanAqua Tool</a></div><div className="v5-proof"><span><ShieldCheck size={16}/> Engineering-led consultancy</span><span><Activity size={16}/> Digital engineering tools</span></div></div><div className="v5-hero-image" role="img" aria-label="Irrigation and water infrastructure landscape"/></div></section>

    <section className="v5-section" id="services"><div className="v5-wrap"><div className="v5-heading"><span className="v5-eyebrow dark">CONSULTANCY SERVICES</span><h2>Professional water engineering, from assessment to documentation.</h2><p>Practical technical support for water infrastructure planning, design, analysis and project development.</p></div><div className="v5-grid">{services.map((service,index)=><article className="v5-card" key={service[0]}><img src={service[2]} alt={service[0]} loading="lazy"/><div className="v5-card-copy"><small>0{index+1}</small><h3>{service[0]}</h3><p>{service[1]}</p><a href="#contact">Discuss this service <ArrowUpRight size={15}/></a></div></article>)}</div></div></section>

    <section className="v5-compare"><div className="v5-wrap"><div className="v5-heading"><span className="v5-eyebrow dark">TWO SIDES OF RAYANAQUA</span><h2>Software or consultancy?</h2><p>One engineering identity, with two complementary ways to support water projects.</p></div><div className="v5-compare-grid"><article><span className="v5-compare-icon"><Waves size={23}/></span><h3>RayanAqua Tool</h3><strong>Engineering software product</strong><p>You design and analyse projects yourself using an integrated desktop engineering workspace.</p><small>CAD · GIS · EPANET · IRRIGATION</small><a href="#tool">Explore the software <ArrowRight size={15}/></a></article><article><span className="v5-compare-icon"><Droplets size={23}/></span><h3>RayanAqua Tech Consultancy</h3><strong>Professional engineering services</strong><p>We provide technical expertise for assessment, design, planning and project documentation.</p><small>ASSESSMENT · DESIGN · PLANNING</small><a href="#services">Explore consultancy <ArrowRight size={15}/></a></article></div></div></section>

    <section className="v5-section v5-tool" id="tool"><div className="v5-wrap"><div className="v5-tool-heading"><div><span className="v5-eyebrow dark">THE ENGINEERING SOFTWARE PRODUCT</span><h2>RayanAqua Tool</h2><p>Integrated Engineering. Smarter Water Solutions.</p></div><div className="v5-download"><span className="v5-eyebrow dark">WINDOWS DESKTOP</span><strong>{release ? 'Version ' + release.version : 'Windows x64'}</strong><small>{release?.channel === 'stable' ? 'Approved stable release' : release ? 'Development preview for evaluation' : releaseChecked ? 'No verified release currently available' : 'Checking the signed release channel…'}</small>{release ? <a className="v5-button" href={release.url} target="_blank" rel="noreferrer"><Download size={17}/>{release.channel === 'stable' ? 'Download for Windows' : 'Download Windows preview'} <ArrowUpRight size={15}/></a> : <a className="v5-button" href="https://github.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy/releases" target="_blank" rel="noreferrer">View release information <ArrowUpRight size={15}/></a>}</div></div><div className="v5-grid">{modules.map((item,index)=>{const Icon=item.icon;return <article className="v5-card v5-module" key={item.name}><img src={item.image} alt={item.name} loading="lazy"/><div className="v5-card-copy"><small>{item.note}</small><h3><Icon size={19}/> {item.name}</h3><p>{item.detail}</p></div></article>})}</div><div className="v5-offline"><span><CheckCircle2 size={20}/></span><div><strong>Designed for offline engineering</strong><p>Initial account activation and team invitation require an internet connection. After activation, supported project work can continue locally; cloud synchronisation and account changes require a connection.</p></div></div><p className="v5-product-note">Module descriptions communicate the product scope. Availability of individual capabilities depends on the current application build.</p><a className="v5-tool-login" href="#workspace-login">Open Engineering Workspace <ArrowRight size={17}/></a></div></section>

    <section className="v5-contact" id="contact"><div className="v5-wrap v5-contact-grid"><div><span className="v5-eyebrow">START A CONVERSATION</span><h2>Tell us about your water project.</h2><p>Share your project location and the support you need. Your enquiry will open in WhatsApp so you can review and send it.</p><div className="v5-direct"><a href={'https://wa.me/'+phone} target="_blank" rel="noreferrer"><MessageCircle size={20}/><span><small>WHATSAPP</small><strong>+254 716 450 981</strong></span><ArrowUpRight size={16}/></a><a href={'mailto:'+email}><Mail size={20}/><span><small>EMAIL</small><strong>{email}</strong></span><ArrowUpRight size={16}/></a></div></div><form className="v5-form" onSubmit={sendEnquiry}><h3>Project enquiry</h3><label>Your name<input required value={contact.name} onChange={e=>setContact({...contact,name:e.target.value})} placeholder="Full name"/></label><label>Project location<input required value={contact.address} onChange={e=>setContact({...contact,address:e.target.value})} placeholder="Town, county or site"/></label><label>Service required<select value={contact.service} onChange={e=>setContact({...contact,service:e.target.value})}>{services.map(s=><option key={s[0]}>{s[0]}</option>)}</select></label><label>Project details<textarea required rows={4} value={contact.details} onChange={e=>setContact({...contact,details:e.target.value})} placeholder="Briefly describe the project and support required…"/></label><button className="v5-button" type="submit">Continue to WhatsApp <MessageCircle size={16}/></button><small>Your message opens in WhatsApp for you to review and send.</small></form></div></section>

    <footer className="v5-footer"><div className="v5-wrap v5-footer-inner"><Brand/><span>Design · Analyse · Innovate · Sustain</span><span>© {new Date().getFullYear()} RayanAqua Tech Consultancy</span></div><div className="v5-wrap v5-footer-bottom"><span>Photo credits: Pexels and Wikimedia Commons.</span><span><a href="https://github.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy" target="_blank" rel="noreferrer">Project repository</a> · <a href={'mailto:'+email}>Contact</a></span></div></footer>

    <div className="v5-login-overlay" id="workspace-login"><div className="v5-login-card"><a className="v5-login-close" href="#home" aria-label="Close sign in"><X size={20}/></a><span className="v5-eyebrow dark">PRIVATE ENGINEER ACCESS</span><h2>{props.authMode==='invite'?'Accept your invitation':props.authMode==='signup'?'Create your engineer account':'Welcome back'}</h2><p>{props.authMode==='invite'?'Set a password to accept your project invitation.':props.authMode==='signup'?'Create an account to start using your private engineering workspace.':'Sign in to access your projects, saved engineering work and team workspace.'}</p><form onSubmit={props.onSubmitAuth}><label>{props.authMode==='invite'?'Invited email address':'Email address'}<input type="email" required autoComplete="email" readOnly={props.authMode==='invite'} value={props.authEmail} onChange={e=>props.setAuthEmail(e.target.value)} placeholder="engineer@company.com"/></label><label>{props.authMode==='invite'?'Create password':'Password'}<input type="password" required minLength={8} autoComplete={props.authMode==='signin'?'current-password':'new-password'} value={props.authPassword} onChange={e=>props.setAuthPassword(e.target.value)} placeholder="At least 8 characters"/></label><button className="v5-button" type="submit" disabled={props.authBusy}>{props.authBusy?'Please wait…':props.authMode==='invite'?'Accept invitation & activate':props.authMode==='signup'?'Create account':'Sign in'} <ArrowRight size={17}/></button></form>{props.authMode!=='invite'&&<><div className="v5-auth-switch">{props.authMode==='signin'?'New engineer?':'Already have an account?'} <button onClick={()=>props.setAuthMode(props.authMode==='signin'?'signup':'signin')}>{props.authMode==='signin'?'Create account':'Sign in'}</button></div><div className="v5-auth-divider">OR</div><button className="v5-google" onClick={props.onGoogleSignIn}>Continue with Google</button></>}{props.notice&&<p className="v5-message">{props.notice}</p>}{props.errorMessage&&<p className="v5-error" role="alert">{props.errorMessage}</p>}<small className="v5-login-foot"><ShieldCheck size={15}/> Authenticated access · Project-level permissions</small></div></div>
  </main>;
}
