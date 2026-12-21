import { useEffect, useState } from 'react';
import { api } from './client';
import { UserPlus, ShieldCheck, Eye, Pencil, UserX, UserCheck, Trash2, RefreshCw } from 'lucide-react';

type Member = { id:string; invited_email:string; user_id:string|null; role:'viewer'|'editor'; status:'invited'|'active'|'disabled'; created_at:string };
type Props = { projectId:string; projectTitle:string };

export default function ProjectTeamPanel({ projectId, projectTitle }: Props) {
  const [members,setMembers]=useState<Member[]>([]);
  const [canManage,setCanManage]=useState(false);
  const [email,setEmail]=useState('');
  const [role,setRole]=useState<'viewer'|'editor'>('viewer');
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const occupied=members.length+1;
  async function refresh(){
    setLoading(true);setError('');
    try{const r=await api.get('/api/projects/'+projectId+'/members');setMembers(r.data.members??[]);setCanManage(Boolean(r.data.canManage));}
    catch(e){setError(e instanceof Error?e.message:'Could not load project members.');}
    finally{setLoading(false);}
  }
  useEffect(()=>{void refresh();},[projectId]);
  async function invite(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError('');setNotice('');
    try{const r=await api.post('/api/projects/'+projectId+'/members',{email,role});setMembers(rows=>[...rows,r.data.member]);setEmail('');setNotice(r.data.invitationSent?'Invitation email sent.':'Existing account added to the project; ask them to sign in.');}
    catch(e){setError(e instanceof Error?e.message:'Invitation could not be sent.');}
    finally{setBusy(false);}
  }
  async function change(member:Member,patch:Partial<Member>){
    setBusy(true);setError('');setNotice('');
    try{const r=await api.put('/api/projects/'+projectId+'/members/'+member.id,patch);setMembers(rows=>rows.map(x=>x.id===member.id?r.data.member:x));setNotice('Project membership updated.');}
    catch(e){setError(e instanceof Error?e.message:'Membership update failed.');}
    finally{setBusy(false);}
  }
  async function remove(member:Member){
    if(!window.confirm('Remove '+member.invited_email+' from this project? If they have no other projects or memberships, their Supabase account will also be permanently deleted.'))return;
    setBusy(true);setError('');setNotice('');
    try{const r=await api.delete('/api/projects/'+projectId+'/members/'+member.id);setMembers(rows=>rows.filter(x=>x.id!==member.id));setNotice(r.data.authAccountDeleted?'Project access removed and unused Supabase account permanently deleted.':r.data.accountRetainedReason?'Project access removed. Supabase account retained: '+r.data.accountRetainedReason:'Project access removed and seat released.');}
    catch(e){setError(e instanceof Error?e.message:'Member could not be removed.');}
    finally{setBusy(false);}
  }
  return <div className="module-layout project-team-panel">
    <div className="page-intro"><div><span className="eyebrow muted">PROJECT GOVERNANCE</span><h1>Team & access</h1><p>Manage who can view or edit {projectTitle}.</p></div><button className="secondary-button" onClick={()=>void refresh()} disabled={loading||busy}><RefreshCw size={16}/> Refresh</button></div>
    {error&&<div className="alert error" role="alert">{error}</div>}{notice&&<div className="alert success" role="status">{notice}</div>}
    <div className="panel">
      <div className="panel-heading"><div><h2>Project team</h2><p>Maximum five people, including the owner.</p></div><span className="status-pill">{occupied} / 5 seats</span></div>
      <div className="team-member-row"><div className="team-member-icon"><ShieldCheck size={19}/></div><div className="team-member-main"><strong>Project owner</strong><small>Full access · manages team and project settings</small></div><span className="team-role owner">Owner</span></div>
      {loading?<div className="empty-state">Loading team…</div>:members.length===0?<div className="empty-state">No invited members yet. Invite up to four collaborators.</div>:members.map(member=><div className="team-member-row" key={member.id}>
        <div className="team-member-icon">{member.role==='viewer'?<Eye size={18}/>:<Pencil size={18}/>}</div>
        <div className="team-member-main"><strong>{member.invited_email}</strong><small>{member.status==='invited'?'Invitation pending':member.status==='disabled'?'Access disabled':'Access enabled'}</small></div>
        {canManage?<select aria-label={'Permission for '+member.invited_email} value={member.role} disabled={busy||member.status==='disabled'} onChange={e=>void change(member,{role:e.target.value as 'viewer'|'editor'})}><option value="viewer">View only</option><option value="editor">Editor</option></select>:<span className="team-role">{member.role==='viewer'?'View only':'Editor'}</span>}
        {canManage&&<button className="icon-button" title={member.status==='disabled'?'Enable access':'Disable access'} aria-label={member.status==='disabled'?'Enable access':'Disable access'} disabled={busy} onClick={()=>void change(member,{status:member.status==='disabled'?'active':'disabled'})}>{member.status==='disabled'?<UserCheck size={17}/>:<UserX size={17}/>}</button>}
        {canManage&&<button className="icon-button danger" title="Remove member" aria-label={'Remove '+member.invited_email} disabled={busy} onClick={()=>void remove(member)}><Trash2 size={17}/></button>}
      </div>)}
    </div>
    {canManage&&<form className="panel team-invite-form" onSubmit={invite}>
      <div className="panel-heading"><div><h2>Invite a collaborator</h2><p>They receive an email invitation to sign in or create their own account.</p></div><UserPlus size={21}/></div>
      <label className="field"><span>Email address</span><input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} placeholder="engineer@example.com"/></label>
      <label className="field"><span>Permission</span><select value={role} onChange={e=>setRole(e.target.value as 'viewer'|'editor')}><option value="viewer">View only — can inspect, cannot change project data</option><option value="editor">Editor — can edit engineering work and save changes</option></select></label>
      <button className="primary-button" type="submit" disabled={busy||occupied>=5||!email.trim()}><UserPlus size={16}/>{busy?'Please wait…':'Send invitation'}</button>
      {occupied>=5&&<p className="field-hint">Project is at capacity. Remove a membership to invite another person.</p>}
    </form>}
    <div className="panel team-permission-note"><h3>Permission safeguards</h3><ul><li>View-only members cannot save or change project engineering data.</li><li>Editors can work in CAD, GIS, EPANET, irrigation and BOQ.</li><li>Only the owner can manage members, project settings or delete the project.</li><li>Disabling access preserves the membership; deleting it releases the seat.</li></ul></div>
  </div>;
}
