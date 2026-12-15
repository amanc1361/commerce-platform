export type DraftCompletion={id:string;tasks:Promise<void>[]};
// Called only after the server confirms the save, before an editor is remounted.
export async function completeAdminDraft(id:string){
 if(typeof window==="undefined")return;
 const detail:DraftCompletion={id,tasks:[]};
 window.dispatchEvent(new CustomEvent("commerce-admin-draft-complete",{detail}));
 await Promise.allSettled(detail.tasks);
}
