import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';

type Props = {
  authMode: 'signin' | 'signup' | 'invite';
  setAuthMode: (mode: 'signin' | 'signup' | 'invite') => void;
  authEmail: string;
  setAuthEmail: (value: string) => void;
  authPassword: string;
  setAuthPassword: (value: string) => void;
  recoveryMode: boolean;
  recoverySessionReady: boolean;
  recoverySecurityQuestion: string;
  setRecoverySecurityQuestion: (value: string) => void;
  recoverySecurityAnswer: string;
  setRecoverySecurityAnswer: (value: string) => void;
  recoveryPassword: string;
  setRecoveryPassword: (value: string) => void;
  recoveryPasswordConfirm: string;
  setRecoveryPasswordConfirm: (value: string) => void;
  onStartSecurityQuestionRecovery: () => void;
  onStartEmailRecovery: () => void;
  onFinishPasswordRecovery: (event: FormEvent<HTMLFormElement>) => void;
  registrationSecurityQuestion: string;
  setRegistrationSecurityQuestion: (value: string) => void;
  registrationSecurityAnswer: string;
  setRegistrationSecurityAnswer: (value: string) => void;
  registrationName: string;
  setRegistrationName: (value: string) => void;
  registrationCompany: string;
  setRegistrationCompany: (value: string) => void;
  registrationPhone: string;
  setRegistrationPhone: (value: string) => void;
  registrationComplete: boolean;
  authBusy: boolean;
  onSubmitAuth: (event: FormEvent<HTMLFormElement>) => void;
  onGoogleSignIn: () => void;
  errorMessage: string;
  notice: string;
};

const phone = '254716450981';
const email = 'rayanaquatech@gmail.com';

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
  ['AquaIrrigation: Irrigation Design', 'Select crops, estimate crop-water needs and support scheduling and distribution design.', 'https://commons.wikimedia.org/wiki/Special:FilePath/Irrigation_through_sprinkler.jpg?width=800', ''],
  ['Project Workspace', 'Organise projects and files and coordinate work between team members.', 'https://images.pexels.com/photos/3862365/pexels-photo-3862365.jpeg?auto=compress&cs=tinysrgb&w=800', ''],
  ['Calculations and Reports', 'Water-demand, pipeline, pump and tank calculations, calculation records and project reports.', 'https://images.pexels.com/photos/3862628/pexels-photo-3862628.jpeg?auto=compress&cs=tinysrgb&w=800', ''],
] as const;

const credits = [
  ['Drip irrigation and mulching', 'https://commons.wikimedia.org/wiki/File:Drip_irrigation_and_mulching.jpg'],
  ['Kenya farm', 'https://commons.wikimedia.org/wiki/File:Kenya_farm.jpg'],
  ['Irrigation through sprinkler', 'https://commons.wikimedia.org/wiki/File:Irrigation_through_sprinkler.jpg'],
  ['Measuring Boise River Streamflow with an ADCP', 'https://commons.wikimedia.org/wiki/File:Measuring_Boise_River_Streamflow_with_an_ADCP.jpg'],
  ['Installation of water pipeline, Swinley Forest - geograph.org.uk - 729342', 'https://commons.wikimedia.org/wiki/File:Installation_of_water_pipeline%2C_Swinley_Forest_-_geograph.org.uk_-_729342.jpg'],
  ['Water Pumping Station - geograph.org.uk - 970579', 'https://commons.wikimedia.org/wiki/File:Water_Pumping_Station_-_geograph.org.uk_-_970579.jpg'],
  ['Surveyor on site', 'https://commons.wikimedia.org/wiki/File:Surveyor_on_site.jpg'],
  ['Smd d081 tee joint at right angles', 'https://commons.wikimedia.org/wiki/File:Smd_d081_tee_joint_at_right_angles.png'],
  ['QGIS 2.0.1-Dufour - Basa de la Mora UTM31 ETRS89 - Screenshot', 'https://commons.wikimedia.org/wiki/File:QGIS_2.0.1-Dufour_-_Basa_de_la_Mora_UTM31_ETRS89_-_Screenshot.png'],
  ['EPANETScreenShotEspanol', 'https://commons.wikimedia.org/wiki/File:EPANETScreenShotEspanol.jpg'],
  ['Pexels 6282077', 'https://www.pexels.com/photo/6282077/'],
  ['Pexels 5324968', 'https://www.pexels.com/photo/5324968/'],
  ['Pexels 37198885', 'https://www.pexels.com/photo/37198885/'],
  ['Pexels 37198881', 'https://www.pexels.com/photo/37198881/'],
  ['Pexels 3862384', 'https://www.pexels.com/photo/3862384/'],
  ['Pexels 3862365', 'https://www.pexels.com/photo/3862365/'],
  ['Pexels 3862628', 'https://www.pexels.com/photo/3862628/'],
] as const;

const validPages = ['index', 'services', 'app', 'contact', 'credits'] as const;
type Page = typeof validPages[number];

function pageFromHash(): Page {
  const hash = window.location.hash.replace(/^#/, '');
  return (validPages as readonly string[]).includes(hash) ? hash as Page : 'index';
}

function Brand() {
  return <b className="ra5-brand">RayanAqua Tech Consultancy</b>;
}

export default function ConsultancyWebsite(props: Props) {
  const [page, setPage] = useState<Page>(pageFromHash);

  useEffect(() => {
    const syncPage = () => {
      const hash = window.location.hash.replace(/^#/, '');
      setPage((validPages as readonly string[]).includes(hash) ? hash as Page : 'index');
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', syncPage);
    return () => window.removeEventListener('hashchange', syncPage);
  }, []);

  useEffect(() => {
    if (props.authMode === 'invite' && window.location.hash !== '#workspace-login') {
      window.location.hash = 'workspace-login';
    }
  }, [props.authMode]);

  // Use the first-party download route so the website initiates the installer download
  // without exposing a GitHub profile or repository page to visitors.
  const downloadUrl = '/download/windows';

  const isInvite = props.authMode === 'invite';
  const isSignup = props.authMode === 'signup';

  const securityQuestions = [
    { value: 'first_school', label: 'What was the name of your first school?' },
    { value: 'first_pet', label: 'What was the name of your first pet?' },
    { value: 'birth_city', label: 'In which town or city were you born?' },
    { value: 'childhood_friend', label: 'What was the first name of a childhood friend?' },
    { value: 'favourite_teacher', label: 'What was the name of a favourite teacher?' },
  ];

  if (props.recoveryMode) return <main className="ra5-site">
    <div className="ra5-login-overlay" style={{ display: 'flex', position: 'relative', minHeight: '100vh' }}>
      <div className="ra5-login-card">
        <span className="ra5-eyebrow">RAYANAQUA ACCOUNT SECURITY</span>
        <h2>{props.recoverySessionReady ? 'Set a new password' : 'Recover your password'}</h2>
        {props.recoverySessionReady ? <>
          <p>Your secure recovery link is verified. Choose a new password to finish recovery.</p>
          <form onSubmit={props.onFinishPasswordRecovery}>
            <label>New password<input type="password" required minLength={8} autoComplete="new-password" value={props.recoveryPassword} onChange={event => props.setRecoveryPassword(event.target.value)} placeholder="At least 8 characters" /></label>
            <label>Confirm new password<input type="password" required minLength={8} autoComplete="new-password" value={props.recoveryPasswordConfirm} onChange={event => props.setRecoveryPasswordConfirm(event.target.value)} placeholder="Enter the new password again" /></label>
            <button className="ra5-button" type="submit" disabled={props.authBusy}>{props.authBusy ? 'Updating password…' : 'Save new password'}</button>
          </form>
        </> : <>
          <p>Enter your account email, select the security question you chose during registration, and enter your saved answer. You can also use email recovery.</p>
          <label>Email address<input type="email" required autoComplete="email" value={props.authEmail} onChange={event => props.setAuthEmail(event.target.value)} placeholder="you@example.com" /></label>
          <label>Security question<select required value={props.recoverySecurityQuestion} onChange={event => props.setRecoverySecurityQuestion(event.target.value)}>{securityQuestions.map(question => <option key={question.value} value={question.value}>{question.label}</option>)}</select></label>
          <label>Security answer<input type="text" required autoComplete="off" value={props.recoverySecurityAnswer} onChange={event => props.setRecoverySecurityAnswer(event.target.value)} placeholder="Your answer from registration" /></label>
          <button className="ra5-button" type="button" disabled={props.authBusy || !props.authEmail.trim() || !props.recoverySecurityAnswer.trim()} onClick={props.onStartSecurityQuestionRecovery}>{props.authBusy ? 'Checking details…' : 'Verify security answer'}</button>
          <p style={{ textAlign: 'center', margin: '14px 0' }}>or</p>
          <button className="ra5-button" type="button" disabled={props.authBusy || !props.authEmail.trim()} onClick={props.onStartEmailRecovery}>Send recovery email</button>
        </>}
        {props.notice && <p className="ra5-message">{props.notice}</p>}
        {props.errorMessage && <p className="ra5-error" role="alert">{props.errorMessage}</p>}
        <p><a href="/">Return to RayanAqua website</a></p>
      </div>
    </div>
  </main>;

  return <main className="ra5-site">
    <header className="ra5-header">
      <nav className="ra5-wrap ra5-nav">
        <Brand />
        <a href="#index" aria-current={page === 'index' ? 'page' : undefined}>Home</a>
        <a href="#services" aria-current={page === 'services' ? 'page' : undefined}>Services</a>
        <a href="#app" aria-current={page === 'app' ? 'page' : undefined}>RayanAqua Tool</a>
        <a href="#contact" aria-current={page === 'contact' ? 'page' : undefined}>Contact</a>
      </nav>
    </header>

    <section hidden={page !== 'index'}>
      <div className="ra5-hero" style={{ backgroundImage: "linear-gradient(90deg,rgba(8,34,52,.9),rgba(8,34,52,.35)),url('https://commons.wikimedia.org/wiki/Special:FilePath/Drip_irrigation_and_mulching.jpg?width=1800')" }}>
        <div className="ra5-wrap">
          <h1>Engineering Water Solutions Through Technology, Innovation and Expertise</h1>
          <p>RayanAqua Tech Consultancy provides water engineering, infrastructure planning, design and technical consultancy.</p>
          <a className="ra5-button" href="#services">Our services</a>
          <a className="ra5-button" href="#app">Explore RayanAqua Tool</a>
        </div>
      </div>
      <div className="ra5-wrap ra5-section">
        <h2>Consultancy services</h2>
        <div className="ra5-grid">
          {services.map(([name, description, image]) => <article className="ra5-item" key={name}>
            <img src={image} alt={name} />
            <h3>{name}</h3>
            <p>{description}</p>
          </article>)}
        </div>
      </div>
      <div className="ra5-wrap ra5-section ra5-comparison">
        <h2>Software or consultancy?</h2>
        <table>
          <tbody>
            <tr><th>RayanAqua Tool</th><th>RayanAqua Tech Consultancy</th></tr>
            <tr><td>Engineering software product</td><td>Professional engineering services</td></tr>
            <tr><td>You design and analyse projects yourself</td><td>We provide technical expertise</td></tr>
            <tr><td>CAD, GIS, EPANET and irrigation</td><td>Assessment, design, planning and documentation</td></tr>
            <tr><td>Desktop engineering workspace</td><td>Consultancy and project support</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section hidden={page !== 'services'}>
      <div className="ra5-hero" style={{ backgroundImage: "linear-gradient(90deg,rgba(8,34,52,.9),rgba(8,34,52,.35)),url('https://images.pexels.com/photos/3862384/pexels-photo-3862384.jpeg?auto=compress&cs=tinysrgb&w=1800')" }}>
        <div className="ra5-wrap">
          <h1>Consultancy services</h1>
          <p>Professional water engineering, from assessment to documentation.</p>
        </div>
      </div>
      <div className="ra5-wrap ra5-section">
        <h2>How we help</h2>
        <div className="ra5-grid">
          {services.map(([name, description, image]) => <article className="ra5-item" key={name}>
            <img src={image} alt={name} />
            <h3>{name}</h3>
            <p>{description}</p>
          </article>)}
        </div>
      </div>
      <div className="ra5-wrap ra5-section" style={{ paddingTop: 0 }}>
        <a className="ra5-button" href="#contact">Request a consultation</a>
      </div>
    </section>

    <section hidden={page !== 'app'}>
      <div className="ra5-hero" style={{ backgroundImage: "linear-gradient(90deg,rgba(8,34,52,.9),rgba(8,34,52,.35)),url('https://images.pexels.com/photos/37198881/pexels-photo-37198881.jpeg?auto=compress&cs=tinysrgb&w=1800')" }}>
        <div className="ra5-wrap">
          <h1>RayanAqua Tool</h1>
          <p>Integrated Engineering. Smarter Water Solutions.</p>
          <a className="ra5-button" href="#workspace-register" onClick={() => props.setAuthMode('signup')}>Register & download for Windows</a>
        </div>
      </div>
      <div className="ra5-wrap ra5-section">
        <h2>Engineering modules</h2>
        <div className="ra5-grid">
          {modules.map(([name, description, image, note]) => <article className="ra5-item" key={name}>
            <img src={image} alt={name} />
            {note && <small>{note}</small>}
            <h3>{name}</h3>
            <p>{description}</p>
          </article>)}
        </div>
      </div>
    </section>

    <section hidden={page !== 'contact'}>
      <div className="ra5-hero" style={{ backgroundImage: "linear-gradient(90deg,rgba(8,34,52,.9),rgba(8,34,52,.35)),url('https://commons.wikimedia.org/wiki/Special:FilePath/Kenya_farm.jpg?width=1800')" }}>
        <div className="ra5-wrap">
          <h1>Talk to our team</h1>
          <p>Tell us where your site is and what you need.</p>
          <a className="ra5-button" href={'https://wa.me/' + phone} target="_blank" rel="noreferrer">WhatsApp</a>
          <a className="ra5-button" href={'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(email)} target="_blank" rel="noreferrer">Gmail</a>
          <a className="ra5-button" href={'mailto:' + email}>Other email</a>
        </div>
      </div>
    </section>

    <section hidden={page !== 'credits'}>
      <div className="ra5-wrap ra5-section">
        <h2>Photo credits</h2>
        <p>Photos from Pexels and Wikimedia Commons. Authors and licences: {credits.map(([name, url], index) => <span key={name}>{index > 0 ? ' · ' : ''}<a href={url} target="_blank" rel="noreferrer">{name}</a></span>)}</p>
      </div>
    </section>

    <footer className="ra5-footer">
      <div className="ra5-wrap">
        © {new Date().getFullYear()} RayanAqua Tech Consultancy &nbsp; <a href="#credits">Photo credits</a>
      </div>
    </footer>

    <div className="ra5-login-overlay" id="workspace-register" style={{ display: (isSignup && window.location.hash === '#workspace-register') || (isInvite && window.location.hash === '#workspace-login') ? 'flex' : 'none', alignItems: 'flex-start', overflowY: 'auto', padding: '24px 16px', boxSizing: 'border-box' }}>
      <div className="ra5-login-card">
        <a className="ra5-login-close" href="#app" aria-label="Close registration" onClick={() => props.setAuthMode('signin')}><X size={20} /></a>
        
        {isInvite ? <>
          <span className="ra5-eyebrow">PRIVATE ENGINEER ACCESS</span>
          <h2>Accept your invitation</h2>
          <p>Set a password to accept your project invitation and access your assigned workspace.</p>
          <form onSubmit={props.onSubmitAuth}>
            <label>Invited email address<input type="email" required autoComplete="email" readOnly value={props.authEmail} onChange={event => props.setAuthEmail(event.target.value)} /></label>
            <label>Create password<input type="password" required minLength={8} autoComplete="new-password" value={props.authPassword} onChange={event => props.setAuthPassword(event.target.value)} placeholder="At least 8 characters" /></label>
            <button className="ra5-button" type="submit" disabled={props.authBusy}>{props.authBusy ? 'Please wait…' : 'Accept invitation & activate'}</button>
          </form>
        </> : <>
          {props.registrationComplete ? <>
            <span className="ra5-eyebrow">ACCOUNT READY</span>
            <h2>Your RayanAqua account is ready.</h2>
            <p>Your registration is complete. Download the Windows installer and sign in with the email and password you just created to activate this device.</p>
            <a className="ra5-button" href={downloadUrl}>Download Windows installer</a>
          </> : <>
            <span className="ra5-eyebrow">RAYANAQUA TOOL ACCOUNT</span>
            <h2>Create your account</h2>
            <p>Register your details before downloading the Windows engineering workspace.</p>
            <form onSubmit={props.onSubmitAuth}>
              <label>Full name<input type="text" required autoComplete="name" maxLength={120} value={props.registrationName} onChange={event => props.setRegistrationName(event.target.value)} placeholder="Your full name" /></label>
              <label>Email address<input type="email" required autoComplete="email" value={props.authEmail} onChange={event => props.setAuthEmail(event.target.value)} placeholder="you@example.com" /></label>
              <label>Company <small>(optional)</small><input type="text" autoComplete="organization" maxLength={160} value={props.registrationCompany} onChange={event => props.setRegistrationCompany(event.target.value)} placeholder="Company or organisation" /></label>
              <label>Phone <small>(optional)</small><input type="tel" autoComplete="tel" maxLength={40} value={props.registrationPhone} onChange={event => props.setRegistrationPhone(event.target.value)} placeholder="Phone number" /></label>
              <label>Choose a security question<select required value={props.registrationSecurityQuestion} onChange={event => props.setRegistrationSecurityQuestion(event.target.value)}>{securityQuestions.map(question => <option key={question.value} value={question.value}>{question.label}</option>)}</select></label>
              <label>Answer to your security question<input type="text" required minLength={2} maxLength={120} autoComplete="off" value={props.registrationSecurityAnswer} onChange={event => props.setRegistrationSecurityAnswer(event.target.value)} placeholder="Enter an answer you will remember" /></label>
              <label>Create password<input type="password" required minLength={8} autoComplete="new-password" value={props.authPassword} onChange={event => props.setAuthPassword(event.target.value)} placeholder="At least 8 characters" /></label>
              <button className="ra5-button" type="submit" disabled={props.authBusy}>{props.authBusy ? 'Creating account…' : 'Register account'}</button>
            </form>
            <p><small>Email confirmation is skipped for registration. Your selected security question and answer are saved securely for account recovery; remember the answer you enter.</small></p>
          </>}
        </>}
        {props.notice && <p className="ra5-message">{props.notice}</p>}
        {props.errorMessage && <p className="ra5-error" role="alert">{props.errorMessage}</p>}
      </div>
    </div>
  </main>;
}
