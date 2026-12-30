import { useEffect, useState } from 'react';
import { LockKeyhole, ShieldCheck, ArrowRight } from 'lucide-react';

type Props = { onUnlock: () => void };
type PinMode = 'checking' | 'create' | 'unlock';

export default function DesktopPinGate({ onUnlock }: Props) {
  const [mode, setMode] = useState<PinMode>('checking');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const invoke = window.__TAURI__?.core?.invoke;
    if (!invoke) { setError('The Windows secure PIN service is unavailable.'); return; }
    void invoke<boolean>('has_local_pin')
      .then(hasPin => setMode(hasPin ? 'unlock' : 'create'))
      .catch(cause => setError(cause instanceof Error ? cause.message : 'Could not check local PIN protection.'));
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invoke = window.__TAURI__?.core?.invoke;
    if (!invoke || busy) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'create') {
        if (pin !== confirm) throw new Error('The PIN entries do not match.');
        await invoke('set_local_pin', { pin });
      } else {
        const valid = await invoke<boolean>('verify_local_pin', { pin });
        if (!valid) throw new Error('Incorrect PIN. Try again.');
      }
      onUnlock();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local PIN could not be verified.');
      setPin('');
      setConfirm('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:24,background:'radial-gradient(ellipse at 50% 0%,#123e55 0%,#071a2a 58%,#061421 100%)',color:'#eaf4f7',fontFamily:'Georgia,serif'}}>
      <section style={{width:'min(100%,430px)',padding:32,border:'1px solid rgba(139,190,203,.25)',borderRadius:20,background:'rgba(9,35,52,.92)',boxShadow:'0 24px 80px rgba(0,0,0,.35)'}}>
        <div style={{width:48,height:48,display:'grid',placeItems:'center',borderRadius:14,background:'rgba(36,164,112,.16)',color:'#56d49a'}}><ShieldCheck size={25}/></div>
        <p style={{fontFamily:'Arial,sans-serif',fontSize:11,letterSpacing:2,color:'#83b6c4',marginTop:24}}>RAYANAQUA TOOL · PRIVATE WORKSPACE</p>
        <h1 style={{fontSize:30,lineHeight:1.15,margin:'8px 0 12px'}}>{mode === 'create' ? 'Create your local PIN' : mode === 'unlock' ? 'Welcome back' : 'Preparing secure access'}</h1>
        <p style={{fontFamily:'Arial,sans-serif',fontSize:14,lineHeight:1.65,color:'#a9c1cb'}}> {mode === 'create' ? 'Set a PIN for this Windows user profile. It is protected by Windows Credential Manager and works without an internet connection.' : 'Enter your local PIN to open your engineering workspace. Your PIN is checked on this computer; no Supabase sign-in is required.'}</p>
        {mode !== 'checking' && <form onSubmit={submit} style={{display:'grid',gap:14,marginTop:24}}>
          <label style={{display:'grid',gap:7,fontFamily:'Arial,sans-serif',fontSize:13,color:'#c8dce2'}}> {mode === 'create' ? 'New PIN (4–12 digits)' : 'Workspace PIN'}
            <input autoFocus type="password" inputMode="numeric" pattern="[0-9]*" minLength={4} maxLength={12} required value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,12))} style={{padding:'14px 15px',borderRadius:10,border:'1px solid #34586b',background:'#061b2a',color:'#fff',fontSize:20,letterSpacing:5,outline:'none'}}/>
          </label>
          {mode === 'create' && <label style={{display:'grid',gap:7,fontFamily:'Arial,sans-serif',fontSize:13,color:'#c8dce2'}}>Confirm PIN
            <input type="password" inputMode="numeric" pattern="[0-9]*" minLength={4} maxLength={12} required value={confirm} onChange={e=>setConfirm(e.target.value.replace(/\D/g,'').slice(0,12))} style={{padding:'14px 15px',borderRadius:10,border:'1px solid #34586b',background:'#061b2a',color:'#fff',fontSize:20,letterSpacing:5,outline:'none'}}/>
          </label>}
          {error && <p role="alert" style={{margin:0,color:'#ff9e9e',fontFamily:'Arial,sans-serif',fontSize:13}}>{error}</p>}
          <button type="submit" disabled={busy} style={{display:'flex',justifyContent:'center',alignItems:'center',gap:10,padding:14,border:0,borderRadius:10,background:'#249b68',color:'#fff',fontWeight:700,cursor:busy?'wait':'pointer'}}><LockKeyhole size={17}/>{busy?'Please wait…':mode==='create'?'Save PIN & open workspace':'Unlock workspace'}<ArrowRight size={16}/></button>
        </form>}
        {mode === 'checking' && !error && <p style={{fontFamily:'Arial,sans-serif',color:'#9eb9c4'}}>Checking this computer…</p>}
        {error && mode === 'checking' && <p role="alert" style={{color:'#ff9e9e',fontFamily:'Arial,sans-serif'}}>{error}</p>}
        <p style={{marginTop:22,fontFamily:'Arial,sans-serif',fontSize:11,color:'#7796a4'}}>Local device protection · Internet not required to unlock</p>
      </section>
    </main>
  );
}
