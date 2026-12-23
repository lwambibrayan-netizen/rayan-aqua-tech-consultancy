import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, ArrowUpRight, Download, Mail, Menu, MessageCircle, Waves, X } from 'lucide-react';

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
] as const;

const modules = [
  ['AquaCAD: Engineering Design', '2D and 3D drawings of pipelines, fittings, valves, pumps, tanks and chambers, with engineering layouts and drawing exchange.', 'https://commons.wikimedia.org/wiki/Special:FilePath/Smd_d081_tee_joint_at_right_angles.png?width=800', 'Sample technical drawing'],
  ['AquaGIS: Geographic Information', 'Import and manage spatial data, map water infrastructure, draw networks and work with coordinates.', 'https://commons.wikimedia.org/wiki/Special:FilePath/QGIS_2.0.1-Dufour_-_Basa_de_la_Mora_UTM31_ETRS89_-_Screenshot.png?width=800', 'Example screen from QGIS'],
  ['AquaEPANET: Network Analysis', 'Simulate distribution networks and analyse pressure, flow, velocity and headloss.', 'https://commons.wikimedia.org/wiki/Special:FilePath/EPANETScreenShotEspanol.jpg?width=800', 'Example screen from EPANET'],
  ['AquaIrrigation: Irrigation Design', 'Select crops, estimate crop-water needs and support scheduling and distribution design.', 'https://commons.wikimedia.org/wiki/Special:FilePath/Irrigation_through_sprinkler.jpg?width=800', 'Irrigation systems'],
  ['Project Workspace', 'Organise projects and files and coordinate work between team members.', 'https://images.pexels.com/photos/3862365/pexels-photo-3862365.jpeg?auto=compress&cs=tinysrgb&w=800', 'Project management'],
  ['Calculations and Reports', 'Water-demand, pipeline, pump and tank calculations, calculation records and project reports.', 'https://images.pexels.com/photos/3862628/pexels-photo-3862628.jpeg?auto=compress&cs=tinysrgb&w=800', 'Engineering documentation'],
] as const;

const credits = [
  ['Drip irrigation and mulching', 'https://commons.wikimedia.org/wiki/File:Drip_irrigation_and_mulching.jpg'],
  ['Kenya farm', 'https://commons.wikimedia.org/wiki/File:Kenya_farm.jpg'],
  ['Irrigation through sprinkler', 'https://commons.wikimedia.org/wiki/File:Irrigation_through_sprinkler.jpg'],
  ['Measuring Boise River Streamflow with an ADCP', 'https://commons.wikimedia.org/wiki/File:Measuring_Boise_River_Streamflow_with_an_ADCP.jpg'],
  ['Installation of water pipeline, Swinley Forest', 'https://commons.wikimedia.org/wiki/File:Installation_of_water_pipeline%2C_Swinley_Forest_-_geograph.org.uk_-_729342'],
  ['Water Pumping Station', 'https://commons.wikimedia.org/wiki/File:Water_Pumping_Station_-_geograph.org.uk_-_970579'],
  ['Surveyor on site', 'https://commons.wikimedia.org/wiki/File:Surveyor_on_site.jpg'],
  ['QGIS screenshot', 'https://commons.wikimedia.org/wiki/File:QGIS_2.0.1-Dufour_-_Basa_de_la_Mora_UTM31_ETRS89_-_Screenshot.png'],
  ['EPANET screenshot', 'https://commons.wikimedia.org/wiki/File:EPANETScreenShotEspanol.jpg'],
  ['Pexels engineering photograph', 'https://www.pexels.com/photo/6282077/'],
];

function Brand() {
  return <a className="ra5-brand" href="#home"><span className="ra5-brand-mark"><Waves size={23}/></span><strong>RayanAqua Tech Consultancy</strong></a>;
}

export default function ConsultancyWebsite(props: Props) {
  const [page, setPage] = useState(() => window.location.hash.replace(/^#/, '') || 'home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [release, setRelease] = useState<{url:string;version:string;channel:'stable'|'preview'}|null>(null);
  const [releaseChecked, setReleaseChecked] = useState(false);

  useEffect(() => {
    const syncPage = () => {
      const next = window.location.hash.replace(/^#/, '') || 'home';
      if (['home', 'services', 'app', 'contact', 'credits'].includes(next)) setPage(next);
      else if (next === 'workspace-login') setPage('home');
      window.scrollTo(0, 0);
      setMenuOpen(false);
    };
    window.addEventListener('hashchange', syncPage);
    return () => window.removeEventListener('hashchange', syncPage);
  }, []);

  useEffect(() => {
    if (props.authMode === 'invite') window.location.hash = 'workspace-login';
  }, [props.authMode]);

  useEffect(() => {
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
          if (active) setRelease({ url: payload.artifactUrl, version: payload.version, channel });
          break;
        } catch { /* Try the next release channel. */ }
      }
      if (active) setReleaseChecked(true);
    };
    void load();
    return () => { active = false; };
  }, []);

  const openLogin = () => { window.location.hash = 'workspace-login'; };
  const isInvite = props.authMode === 'invite';

  return <main className="ra5-site">
    <header className="ra5-header"><div className="ra5-wrap ra5-nav"><Brand/><button className="ra5-menu" onClick={() => setMenuOpen(v => !v)} aria-label="Toggle navigation">{menuOpen ? <X/> : <Menu/>}</button><nav className={menuOpen ? 'ra5-links open' : 'ra5-links'}><a href="#home" aria-current={page==='home'?'page':undefined} onClick={() => setMenuOpen(false)}>Home</a><a href="#services" aria-current={page==='services'?'page':undefined} onClick={() => setMenuOpen(false)}>Services</a><a href="#app" aria-current={page==='app'?'page':undefined} onClick={() => setMenuOpen(false)}>RayanAqua Tool</a><a href="#contact" aria-current={page==='contact'?'page':undefined} onClick={() => setMenuOpen(false)}>Contact</a></nav></div></header>

    <section hidden={page!=='home'}><div className="ra5-hero" style={{backgroundImage:"linear-gradient(90deg,rgba(8,34,52,.9),rgba(8,34,52,.35)),url('https://commons.wikimedia.org/wiki/Special:FilePath/Drip_irrigation_and_mulching.jpg?width=1800')"}}><div className="ra5-wrap"><h1>Engineering Water Solutions Through Technology, Innovation and Expertise</h1><p>RayanAqua Tech Consultancy provides water engineering, infrastructure planning, design and technical consultancy.</p><a className="ra5-button" href="#services">Our services</a><a className="ra5-button" href="#app">Explore RayanAqua Tool</a></div></div><div className="ra5-wrap ra5-section"><h2>Consultancy services</h2><div className="ra5-grid">{services.map(([name,description,image])=><article className="ra5-item" key={name}><img src={image} alt={name} loading="lazy"/><h3>{name}</h3><p>{description}</p></article>)}</div></div><div className="ra5-wrap ra5-section ra5-comparison"><h2>Software or consultancy?</h2><table><tbody><tr><th>RayanAqua Tool</th><th>RayanAqua Tech Consultancy</th></tr><tr><td>Engineering software product</td><td>Professional engineering services</td></tr><tr><td>You design and analyse projects yourself</td><td>We provide technical expertise</td></tr><tr><td>CAD, GIS, EPANET and irrigation</td><td>Assessment, design, planning and documentation</td></tr><tr><td>Desktop engineering workspace</td><td>Consultancy and project support</td></tr></tbody></table></div></section>

    <section hidden={page!=='services'}><div className="ra5-hero" style={{backgroundImage:"linear-gradient(90deg,rgba(8,34,52,.9),rgba(8,34,52,.35)),url('https://images.pexels.com/photos/3862384/pexels-photo-3862384.jpeg?auto=compress&cs=tinysrgb&w=1800')"}}><div className="ra5-wrap"><h1>Consultancy services</h1><p>Professional water engineering, from assessment to documentation.</p></div></div><div className="ra5-wrap ra5-section"><h2>How we help</h2><div className="ra5-grid">{services.map(([name,description,image])=><article className="ra5-item" key={name}><img src={image} alt={name} loading="lazy"/><h3>{name}</h3><p>{description}</p></article>)}</div></div><div className="ra5-wrap ra5-section"><a className="ra5-button" href="#contact">Request a consultation</a></div></section>

    <section hidden={page!=='app'}><div className="ra5-hero" style={{backgroundImage:"linear-gradient(90deg,rgba(8,34,52,.9),rgba(8,34,52,.35)),url('https://images.pexels.com/photos/37198881/pexels-photo-37198881.jpeg?auto=compress&cs=tinysrgb&w=1800')"}}><div className="ra5-wrap"><h1>RayanAqua Tool</h1><p>Integrated Engineering. Smarter Water Solutions.</p><a className="ra5-button" href="#download-link">Download for Windows</a></div></div><div className="ra5-wrap ra5-section"><h2>Engineering modules</h2><div className="ra5-grid">{modules.map(([name,description,image,note])=><article className="ra5-item" key={name}><img src={image} alt={name} loading="lazy"/><small>{note}</small><h3>{name}</h3><p>{description}</p></article>)}</div><div id="download-link" className="ra5-download"><h2>Windows desktop download</h2><p>{release ? 'Version '+release.version : releaseChecked ? 'No verified Windows release is currently available.' : 'Checking the signed Windows release channel…'}</p>{release ? <a className="ra5-button" href={release.url} target="_blank" rel="noreferrer"><Download size={17}/> Download for Windows <ArrowUpRight size={15}/></a> : <a className="ra5-button" href="https://github.com/lwambibrayan-netizen/rayan-aqua-tech-consultancy/releases" target="_blank" rel="noreferrer">View release information <ArrowUpRight size={15}/></a>}</div></div></section>

    <section hidden={page!=='contact'}><div className="ra5-hero" style={{backgroundImage:"linear-gradient(90deg,rgba(8,34,52,.9),rgba(8,34,52,.35)),url('https://commons.wikimedia.org/wiki/Special:FilePath/Kenya_farm.jpg?width=1800')"}}><div className="ra5-wrap"><h1>Talk to our team</h1><p>Tell us where your site is and what you need.</p><div className="ra5-contact-buttons"><a className="ra5-button" href={'https://wa.me/'+phone} target="_blank" rel="noreferrer"><MessageCircle size={17}/> WhatsApp</a><a className="ra5-button" href={'https://mail.google.com/mail/?view=cm&fs=1&to='+encodeURIComponent(email)} target="_blank" rel="noreferrer"><Mail size={17}/> Gmail</a><a className="ra5-button" href={'mailto:'+email}><Mail size={17}/> Other email</a></div></div></div></section>

    <section hidden={page!=='credits'}><div className="ra5-wrap ra5-section"><h2>Photo credits</h2><p>Photographs and reference images are credited to their respective sources.</p><ul className="ra5-credits">{credits.map(([name,url])=><li key={name}><a href={url} target="_blank" rel="noreferrer">{name}</a></li>)}</ul></div></section>

    <footer className="ra5-footer"><div className="ra5-wrap ra5-footer-inner"><Brand/><span>© {new Date().getFullYear()} RayanAqua Tech Consultancy</span><a href="#credits">Photo credits</a></div></footer>

    <div className="ra5-login-overlay" id="workspace-login" style={{display:isInvite && window.location.hash==='#workspace-login'?'flex':undefined}}><div className="ra5-login-card"><a className="ra5-login-close" href="#home" aria-label="Close sign in"><X size={20}/></a><span className="ra5-eyebrow">PRIVATE ENGINEER ACCESS</span><h2>Accept your invitation</h2><p>Set a password to accept your project invitation and access your assigned workspace.</p><form onSubmit={props.onSubmitAuth}><label>Invited email address<input type="email" required autoComplete="email" readOnly value={props.authEmail} onChange={e=>props.setAuthEmail(e.target.value)}/></label><label>Create password<input type="password" required minLength={8} autoComplete="new-password" value={props.authPassword} onChange={e=>props.setAuthPassword(e.target.value)} placeholder="At least 8 characters"/></label><button className="ra5-button" type="submit" disabled={props.authBusy}>{props.authBusy?'Please wait…':'Accept invitation & activate'} <ArrowRight size={17}/></button></form>{props.notice&&<p className="ra5-message">{props.notice}</p>}{props.errorMessage&&<p className="ra5-error" role="alert">{props.errorMessage}</p>}</div></div>
  </main>;
}
