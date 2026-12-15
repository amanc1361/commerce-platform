"use client";
import {completeAdminDraft} from "@/lib/admin-draft-events";
import {useNavigationGuard,useMayLeave} from "./admin-navigation-guard";
import {AdminDraftRecovery} from "./admin-draft-recovery";

import {FormEvent,useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {KeyRound,Search,ShieldCheck,Trash2,UserCog} from "lucide-react";
import {useAdminPermissions} from "./admin-shell";
import {api} from "@/lib/api";

type User={id:string;username:string;phone:string;first_name:string;last_name:string;email:string;is_active:boolean;roles:string[];orders:number;created_at:string};
type UserPage={items:User[];total:number};
type Permission={id:string;code:string};
type Role={id:string;code:string;title:string;permissions:string[]};
type Overview={roles:Role[];permissions:Permission[]};

const builtIn=new Set(["customer","administrator","catalog_manager","order_manager"]);
const permissionLabels:Record<string,string>={"catalog.read":"مشاهده کاتالوگ","catalog.write":"ویرایش کاتالوگ","orders.read":"مشاهده سفارش‌ها","orders.write":"مدیریت سفارش‌ها","customers.read":"مشاهده مشتریان","settings.write":"تنظیمات سامانه","analytics.read":"آمار فروش","imports.read":"مشاهده ایمپورت","imports.write":"اجرای ایمپورت","promotions.read":"مشاهده تخفیف‌ها","promotions.write":"مدیریت تخفیف‌ها","returns.read":"مشاهده مرجوعی","returns.write":"مدیریت مرجوعی","refunds.write":"ثبت بازپرداخت","reviews.read":"مشاهده نقدها","reviews.write":"مدیریت نقدها","content.read":"مشاهده محتوا","content.write":"مدیریت محتوا","users.read":"مشاهده کاربران","users.write":"مدیریت کاربران","roles.read":"مشاهده نقش‌ها","roles.write":"مدیریت نقش‌ها"};

export function AdminAccess(){
 const mayLeave=useMayLeave();
 const [identityDirty,setIdentityDirty]=useState(false);
 const [newRole,setNewRole]=useState({title:"",code:"",permissions:[] as string[]});
 const[users,setUsers]=useState<UserPage>({items:[],total:0}),[overview,setOverview]=useState<Overview>({roles:[],permissions:[]}),[query,setQuery]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const permissions=useAdminPermissions();
 const canWrite=permissions.includes("users.write");
 const canWriteRoles=permissions.includes("roles.write");
 const [tab,setTab]=useState<"users"|"roles">("users");
 const [accessUser,setAccessUser]=useState<User|null>(null);
 const [formError,setFormError]=useState("");
 const [editing,setEditing]=useState<User | "new" | null>(null);
 useNavigationGuard((!!editing&&identityDirty)||!!newRole.title||!!newRole.code||!!newRole.permissions.length,busy);
 async function saveIdentity(event:FormEvent<HTMLFormElement>){
   event.preventDefault();
   if(!editing||busy)return;
   const data=new FormData(event.currentTarget);
   setBusy(true);setMessage("");setFormError("");
   try{
     const id=editing==="new"?"":editing.id;
     await api(id?`/admin/access/users/${id}`:"/admin/access/users",{
       method:id?"PATCH":"POST",body:JSON.stringify({
         first_name:data.get("first_name"),last_name:data.get("last_name"),username:data.get("username"),
         password:data.get("password"),roles:data.getAll("roles"),
       }),
     });
     setEditing(null);setMessage("اطلاعات کاربر ذخیره شد.");await load(query);
   }catch(error){setFormError(error instanceof Error?error.message:"ذخیره اطلاعات کاربر انجام نشد.")}
   finally{setBusy(false);}
 }
 const load=useCallback(async(search="")=>{try{const[userData,roleData]=await Promise.all([api<UserPage>(`/admin/access/users?limit=100&q=${encodeURIComponent(search)}`),api<Overview>("/admin/access/roles")]);setUsers(userData);setOverview(roleData)}catch(error){setMessage(error instanceof Error?error.message:"دریافت دسترسی‌ها انجام نشد.")}},[]);
 useEffect(()=>{void load()},[load]);
 async function saveUser(user:User,next:{active:boolean;roles:string[]}){setBusy(true);try{await api(`/admin/access/users/${user.id}`,{method:"PUT",body:JSON.stringify({is_active:next.active,roles:next.roles})});await completeAdminDraft(`user-access:${user.id}`);setAccessUser(null);setMessage(`دسترسی ${user.username||user.phone} ذخیره شد.`);await load(query)}catch(error){setFormError(error instanceof Error?error.message:"تغییر دسترسی انجام نشد.")}finally{setBusy(false)}}
 async function saveRole(role:Role){setBusy(true);try{await api(`/admin/access/roles/${role.id}`,{method:"PUT",body:JSON.stringify({title:role.title,permissions:role.permissions})});setMessage(`نقش «${role.title}» به‌روزرسانی شد.`);await load(query)}catch(error){setMessage(error instanceof Error?error.message:"ذخیره نقش انجام نشد.")}finally{setBusy(false)}}
 async function removeRole(role:Role){setBusy(true);try{await api(`/admin/access/roles/${role.id}`,{method:"DELETE"});setMessage(`نقش «${role.title}» حذف شد.`);await load(query)}catch(error){setMessage(error instanceof Error?error.message:"حذف نقش انجام نشد.")}finally{setBusy(false)}}
 async function createRole(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget,data=new FormData(form);setBusy(true);try{await api("/admin/access/roles",{method:"POST",body:JSON.stringify({code:data.get("code"),title:data.get("title"),permissions:data.getAll("permissions")})});await completeAdminDraft("role:new");setNewRole({title:"",code:"",permissions:[]});form.reset();setMessage("نقش جدید ایجاد شد.");await load(query)}catch(error){setMessage(error instanceof Error?error.message:"ایجاد نقش انجام نشد.")}finally{setBusy(false)}}
 function search(event:FormEvent){event.preventDefault();void load(query)}
 return <section id="access" className="admin-access"><p className="admin-message" role="status">{message}</p>
  <div className="access-navigation" role="group" aria-label="بخش‌های مدیریت دسترسی">
    <button type="button" aria-pressed={tab==="users"} onClick={()=>{if(!busy&&mayLeave())setTab("users")}}>کاربران</button>
    <button type="button" aria-pressed={tab==="roles"} onClick={()=>{if(!busy&&mayLeave())setTab("roles")}}>نقش‌ها و مجوزها</button>
    {tab==="users"&&canWrite&&<button type="button" className="admin-primary" onClick={()=>{if(!busy&&mayLeave()){setFormError("");setIdentityDirty(false);setEditing("new");}}}>افزودن کاربر</button>}
  </div>
  {editing&&<AccessDialog title={editing==="new"?"افزودن کاربر":"ویرایش اطلاعات کاربر"} busy={busy} close={()=>{if(!busy&&mayLeave()){setEditing(null);setIdentityDirty(false)}}}><form className="staff-fields" key={editing==="new"?"new":editing.id} onSubmit={saveIdentity} onChange={()=>setIdentityDirty(true)}>
    <div className="staff-identity-fields">
      <label>نام<input name="first_name" required maxLength={80} defaultValue={editing==="new"?"":editing.first_name}/></label>
      <label>نام خانوادگی<input name="last_name" required maxLength={80} defaultValue={editing==="new"?"":editing.last_name}/></label>
      <label>نام کاربری<input name="username" dir="ltr" required={editing==="new"||!!editing.username} minLength={3} maxLength={64} autoComplete="off" defaultValue={editing==="new"?"":editing.username}/></label>
      <label>{editing==="new"?"رمز عبور":"رمز جدید (اختیاری)"}<input name="password" type="password" dir="ltr" required={editing==="new"} minLength={10} maxLength={72} autoComplete="new-password"/></label>
    </div>
    {editing==="new"&&<fieldset><legend>نقش‌های کاربر</legend><div className="access-role-pills">
      {overview.roles.filter(role=>role.code!=="customer"&&role.permissions.length).map(role=><label key={role.id}><input type="checkbox" name="roles" value={role.code}/>{role.title}</label>)}
    </div></fieldset>}
    {formError&&<p role="alert">{formError}</p>}
    <footer><button type="button" disabled={busy} onClick={()=>{if(!busy&&mayLeave()){setEditing(null);setIdentityDirty(false)}}}>انصراف</button><button className="staff-save" disabled={busy}>ذخیره کاربر</button></footer>
  </form></AccessDialog>}
  {tab==="users"&&<form className="access-search" onSubmit={search}><Search/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="نام و نام خانوادگی، نام کاربری، موبایل یا ایمیل"/><button disabled={busy}>جست‌وجو</button></form>}
  {tab==="users"&&<div className="access-users">
    <header><div><UserCog/><h3>کاربران</h3></div><span>{users.total.toLocaleString("fa-IR")} حساب</span></header>
    {users.items.map(user=><article className="access-list-row" key={user.id}>
      <div><strong>{[user.first_name,user.last_name].filter(Boolean).join(" ")||user.username||"کاربر بدون نام"}</strong>
      <small dir="ltr">{[user.username,user.phone].filter(Boolean).join(" · ")}</small></div>
      <span data-active={user.is_active}>{user.is_active?"فعال":"غیرفعال"}</span>
      <span>{user.roles.map(code=>overview.roles.find(role=>role.code===code)?.title||code).join("، ")||"—"}</span>
      {canWrite&&<div className="access-row-actions">
        <button type="button" onClick={()=>{if(!busy&&mayLeave()){setFormError("");setIdentityDirty(false);setEditing(user);}}}>ویرایش اطلاعات</button>
        <button type="button" onClick={()=>{if(!busy&&mayLeave()){setFormError("");setAccessUser(user);}}}>مدیریت دسترسی</button>
      </div>}
    </article>)}
    {!users.items.length&&<p>کاربری با این مشخصات پیدا نشد.</p>}
  </div>}
  {accessUser&&<AccessDialog title="مدیریت دسترسی کاربر" busy={busy} close={()=>{if(!busy&&mayLeave())setAccessUser(null)}}>
    <UserAccessCard key={accessUser.id} user={accessUser} roles={overview.roles} busy={busy}
      cancel={()=>{if(!busy&&mayLeave())setAccessUser(null)}} save={next=>void saveUser(accessUser,next)}/>
    {formError&&<p role="alert">{formError}</p>}
  </AccessDialog>}
  {tab==="roles"&&<div className="access-roles"><header><div><KeyRound/><h3>نقش‌ها و مجوزها</h3></div><span>{overview.roles.length.toLocaleString("fa-IR")} نقش</span></header><div className="role-grid">{overview.roles.map(role=><RoleCard key={role.id} initial={role} permissions={overview.permissions} busy={busy||!canWriteRoles} save={saveRole} remove={removeRole}/>)}</div>
   {canWriteRoles&&<details id="role-create" className="role-create"><summary>ایجاد نقش سفارشی</summary><form onSubmit={createRole}><AdminDraftRecovery id="role:new" label="نقش جدید" value={newRole} baseline={null} dirty={!!newRole.title||!!newRole.code||!!newRole.permissions.length} enabled={canWriteRoles} busy={busy} restore={v=>{setNewRole(v);document.getElementById("role-create")?.setAttribute("open","")}}/><label>عنوان<input name="title" value={newRole.title} onChange={e=>setNewRole(v=>({...v,title:e.target.value}))} required placeholder="کارشناس پشتیبانی"/></label><label>کد انگلیسی<input name="code" value={newRole.code} onChange={e=>setNewRole(v=>({...v,code:e.target.value}))} dir="ltr" required pattern="[a-z][a-z0-9_]{2,31}" placeholder="support_agent"/></label>{newRole.permissions.map(code=><input key={code} type="hidden" name="permissions" value={code}/>)}<PermissionChecks permissions={overview.permissions} selected={newRole.permissions} disabled={busy} onToggle={code=>setNewRole(v=>({...v,permissions:v.permissions.includes(code)?v.permissions.filter(item=>item!==code):[...v.permissions,code]}))}/><button className="admin-primary" disabled={busy}>ایجاد نقش</button></form></details>}
  </div>}
 </section>
}

function AccessDialog({title,busy,close,children}:{title:string;busy:boolean;close:()=>void;children:ReactNode}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{dialog.current?.showModal();},[]);
 return <dialog ref={dialog} className="staff-dialog" aria-label={title} onCancel={event=>{event.preventDefault();if(!busy)close();}}>
   <header><h3>{title}</h3><button type="button" disabled={busy} onClick={close} aria-label="بستن پنجره">×</button></header>
   {children}
 </dialog>;
}

function UserAccessCard({user,roles,busy,cancel,save}:{user:User;roles:Role[];busy:boolean;cancel:()=>void;save:(value:{active:boolean;roles:string[]})=>void}){
 const [active,setActive]=useState(user.is_active);
 const [selected,setSelected]=useState(user.roles);
 const name=[user.first_name,user.last_name].filter(Boolean).join(" ")||user.username||"کاربر بدون نام";
 const changed=active!==user.is_active||selected.length!==user.roles.length||selected.some(role=>!user.roles.includes(role));
 useNavigationGuard(changed,busy);
 return <form className="staff-access-form" onSubmit={event=>{event.preventDefault();if(changed&&!busy)save({active,roles:selected});}}><AdminDraftRecovery id={`user-access:${user.id}`} label="دسترسی کاربر" value={{active,selected}} baseline={user.roles.concat(String(user.is_active))} dirty={changed} busy={busy} restore={v=>{setActive(v.active);setSelected(v.selected)}}/>
   <div className="staff-access-account">
     <div><strong>{name}</strong><small dir="ltr">{user.username||user.phone}</small></div>
     <label><input type="checkbox" checked={active} disabled={busy} onChange={event=>setActive(event.target.checked)}/> حساب فعال</label>
   </div>
   <fieldset disabled={busy}><legend>نقش‌های حساب</legend>
     <div className="staff-role-options">{roles.map(role=><label key={role.code}>
       <input type="checkbox" checked={selected.includes(role.code)} disabled={role.code==="customer"}
         onChange={()=>setSelected(current=>current.includes(role.code)?current.filter(code=>code!==role.code):[...current,role.code])}/>
       <span>{role.title}</span>
     </label>)}</div>
   </fieldset>
   <footer><button type="button" disabled={busy} onClick={cancel}>انصراف</button>
     <button type="submit" className="staff-save" disabled={busy||!changed}>{busy?"در حال ذخیره…":"ذخیره دسترسی"}</button></footer>
 </form>;
}

function RoleCard({initial,permissions,busy,save,remove}:{initial:Role;permissions:Permission[];busy:boolean;save:(role:Role)=>Promise<void>;remove:(role:Role)=>Promise<void>}){const[role,setRole]=useState(initial);useEffect(()=>setRole(initial),[initial]);const changed=JSON.stringify(role)!==JSON.stringify(initial);useNavigationGuard(changed,busy&&changed);const locked=role.code==="administrator"||role.code==="customer";return <article className="access-role" data-locked={locked}><AdminDraftRecovery id={`role:${initial.id}`} label="نقش" value={role} baseline={initial} dirty={changed} enabled={!locked} busy={busy} restore={setRole}/><header><div><input aria-label="عنوان نقش" value={role.title} disabled={locked||busy} onChange={event=>setRole({...role,title:event.target.value})}/><bdi dir="ltr">{role.code}</bdi></div>{locked&&<ShieldCheck/>}</header><PermissionChecks permissions={permissions} selected={role.permissions} disabled={locked||busy} onToggle={code=>setRole({...role,permissions:role.permissions.includes(code)?role.permissions.filter(value=>value!==code):[...role.permissions,code]})}/><footer>{locked?<small>این نقش سیستمی محافظت شده است.</small>:<><button type="button" disabled={busy} onClick={()=>void save(role)}>ذخیره نقش</button>{!builtIn.has(role.code)&&<button className="danger" type="button" disabled={busy} onClick={()=>void remove(role)}><Trash2/> حذف</button>}</>}</footer></article>}

function PermissionChecks({permissions,selected,disabled=false,onToggle,name}:{permissions:Permission[];selected:string[];disabled?:boolean;onToggle?:(code:string)=>void;name?:string}){return <div className="permission-grid">{permissions.map(permission=><label key={permission.code} data-selected={selected.includes(permission.code)}><input type="checkbox" name={name} value={permission.code} checked={name?undefined:selected.includes(permission.code)} defaultChecked={name?selected.includes(permission.code):undefined} disabled={disabled} onChange={()=>onToggle?.(permission.code)}/><span>{permissionLabels[permission.code]||permission.code}<small dir="ltr">{permission.code}</small></span></label>)}</div>}
