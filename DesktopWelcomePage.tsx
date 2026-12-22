import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity, ArrowRight, Box, CheckCircle2, Cloud, Database, Gauge,
  Layers3, LockKeyhole, MapPinned, ShieldCheck, Sprout, Waves, WifiOff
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

const modules = [
  { icon: Waves, name: 'Hydraulic modelling', detail: 'EPANET network design and simulation' },
  { icon: Box, name: 'CAD & 3D drafting', detail: 'Engineering drawings and components' },
  { icon: MapPinned, name: 'GIS & terrain', detail: 'Spatial data, routes and terrain analysis' },
  { icon: Sprout, name: 'Irrigation design', detail: 'Crop water demand and field systems' },
  { icon: Database, name: 'Project data', detail: 'Drawings, models and local project records' },
  { icon: Activity, name: 'BOQ & reports', detail: 'Quantities, calculations and outputs' },
];

export default function DesktopWelcomePage(props: Props) {
  const [online, setOnline] = useState(() => navigator.onLine);
  const isInvite = props.authMode === 'invite';
  const isSignup = props.authMode === 'signup';
  const isDesktop = '__TAURI_INTERNALS__' in window;
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  return (
    <main className="ra-desktop-welcome">
      <header className="ra-tool-header">
        <a className="ra-tool-brand" href="#tool-home" aria-label="RayanAqua Tool home">
          <span className="ra-tool-mark"><Waves size={25}/></span>
          <span><strong>RayanAqua <b>Tool</b></strong><small>ENGINEERING WORKSPACE</small></span>
        </a>
        <div className="ra-tool-header-status">
          <span className={online ? 'ra-tool-online' : 'ra-tool-offline'}>{online ? <Cloud size={15}/> : <WifiOff size={15}/>} {online ? 'Internet available' : 'Offline'}</span>
          <span className="ra-tool-version">WINDOWS DESKTOP</span>
        </div>
      </header>

      <section className="ra-tool-main" id="tool-home">
        <div className="ra-tool-intro">
          <span className="ra-tool-kicker"><span/> ENGINEERING SOFTWARE · WINDOWS</span>
          <h1>One workspace.<br/><em>Every water system.</em></h1>
          <p className="ra-tool-lead">RayanAqua Tool brings water engineering design, hydraulic modelling, CAD drafting, GIS analysis and irrigation planning into one project-based desktop application.</p>
          <div className="ra-tool-capabilities">
            <span><CheckCircle2 size={16}/> Integrated engineering workflows</span>
            <span><LockKeyhole size={16}/> Private project workspaces</span>
            <span><Database size={16}/> Local project data</span>
          </div>
          <div className="ra-tool-module-grid">
            {modules.map(item => {
              const Icon = item.icon;
              return <article className="ra-tool-module" key={item.name}><span><Icon size={19}/></span><div><strong>{item.name}</strong><small>{item.detail}</small></div></article>;
            })}
          </div>
          <div className="ra-tool-offline-note"><WifiOff size={17}/><span><strong>Designed for offline engineering.</strong> Activate your account and accept team invitations online once. Then use supported local tools and saved projects without a continuous internet connection. Cloud sync and account changes require a connection.</span></div>
        </div>

        <aside className="ra-tool-access">
          <div className="ra-tool-access-top">
            <span className="ra-tool-access-icon"><ShieldCheck size={23}/></span>
            <span className="ra-tool-kicker">{isInvite ? 'TEAM INVITATION' : 'SECURE ENGINEER ACCESS'}</span>
          </div>
          <h2>{isInvite ? 'Activate your access.' : isSignup ? 'Create your account.' : 'Welcome back.'}</h2>
          <p>{isInvite ? 'Set a password to accept your project invitation. An internet connection is required for this first activation.' : isSignup ? 'Create your RayanAqua engineer account to start working with private project data.' : 'Sign in to open your projects, engineering tools and saved work.'}</p>
          <form onSubmit={props.onSubmitAuth} className="ra-tool-auth-form">
            <label>{isInvite ? 'Invited email address' : 'Email address'}
              <input type="email" autoComplete="email" required value={props.authEmail} readOnly={isInvite} onChange={event => props.setAuthEmail(event.target.value)} placeholder="engineer@company.com"/>
            </label>
            <label>{isInvite ? 'Create password' : 'Password'}
              <input type="password" autoComplete={isSignup || isInvite ? 'new-password' : 'current-password'} minLength={8} required value={props.authPassword} onChange={event => props.setAuthPassword(event.target.value)} placeholder="At least 8 characters"/>
            </label>
            <button className="ra-tool-submit" type="submit" disabled={props.authBusy || (!online && (isSignup || isInvite || !isDesktop))}>{props.authBusy ? 'Please wait…' : isInvite ? 'Accept invitation & activate' : isSignup ? 'Create engineer account' : 'Sign in to RayanAqua'} <ArrowRight size={17}/></button>
          </form>
          {!isInvite && <>
            <div className="ra-tool-auth-switch">{isSignup ? 'Already have an account?' : 'New engineer?' } <button type="button" onClick={() => props.setAuthMode(isSignup ? 'signin' : 'signup')}>{isSignup ? 'Sign in' : 'Create account'}</button></div>
            <div className="ra-tool-divider"><span/>OR<span/></div>
            <button type="button" className="ra-tool-google" onClick={props.onGoogleSignIn} disabled={!online || props.authBusy}>Continue with Google</button>
          </>}
          {props.notice && <p className="ra-tool-notice">{props.notice}</p>}
          {props.errorMessage && <p className="ra-tool-error" role="alert">{props.errorMessage}</p>}
          <div className="ra-tool-security"><LockKeyhole size={14}/> Account-protected · Project-level access controls</div>
        </aside>
      </section>
      <footer className="ra-tool-footer">
        <span>RayanAqua Tool <i/> Water engineering design environment</span>
        <span>Build · Model · Analyse · Document</span>
      </footer>
    </main>
  );
}
