"use client";
import {createContext,useContext,useEffect,useRef} from "react";

type Pending={dirty:boolean;busy:boolean};
type Guards=Map<symbol,Pending>;
export const NavigationGuards=createContext<Guards|null>(null);

export function useNavigationGuard(dirty:boolean,busy=false){
  const guards=useContext(NavigationGuards);
  const key=useRef(Symbol());
  useEffect(()=>{
    if(!guards||(!dirty&&!busy))return;
    const token=key.current;
    guards.set(token,{dirty,busy});
    return ()=>{guards.delete(token)};
  },[guards,dirty,busy]);
  return key.current;
}

export function mayLeave(guards:Guards,except?:symbol){
  if([...guards.values()].some(item=>item.busy)){
    window.alert("عملیات در حال انجام است. پس از پایان آن دوباره تلاش کنید.");
    return false;
  }
  return !guards.size||(except!==undefined&&guards.size===1&&guards.has(except))||window.confirm("تغییرات ذخیره نشده‌اند. بدون ذخیره از این صفحه خارج می‌شوید؟");
}

export function useGuardedNavigation(){
  const guards=useContext(NavigationGuards);
  return (event:{preventDefault:()=>void})=>{
    if(guards&&!mayLeave(guards))event.preventDefault();
  };
}

// Next's router and the saved-view filters both listen for popstate. If a
// traversal cannot be cancelled, restore the original entry before either
// listener sees the destination. Do not push synthetic history entries.
export function useHistoryGuard(guards:Guards){
  useEffect(()=>{
    type Entry={index:number;key:string;url:string};
    type Traversal=Event & {navigationType:string;destination:Entry & {sameDocument:boolean}};
    const navigation=(window as Window & {navigation?:EventTarget & {currentEntry:Entry|null}}).navigation;
    if(!navigation)return;
    let rejected:{key:string;offset:number}|undefined;
    let restoring="";
    function navigate(event:Event){
      const {navigationType,destination}=event as Traversal;
      const from=navigation!.currentEntry;
      rejected=undefined;
      if(restoring&&destination.key===restoring)return;
      restoring="";
      if(!from||navigationType!=="traverse"||!destination.sameDocument||destination.index<0)return;
      const target=new URL(destination.url);
      if(target.pathname===location.pathname&&target.search===location.search)return;
      if(mayLeave(guards))return;
      if(event.cancelable)event.preventDefault();
      else rejected={key:from.key,offset:from.index-destination.index};
    }
    function pop(event:PopStateEvent){
      if(restoring&&navigation!.currentEntry?.key===restoring){
        restoring="";
        event.stopImmediatePropagation();
        return;
      }
      if(!rejected?.offset)return;
      event.stopImmediatePropagation();
      restoring=rejected.key;
      const {offset}=rejected;
      rejected=undefined;
      history.go(offset);
    }
    navigation.addEventListener("navigate",navigate);
    window.addEventListener("popstate",pop,true);
    return ()=>{
      navigation.removeEventListener("navigate",navigate);
      window.removeEventListener("popstate",pop,true);
    };
  },[guards]);
}

export function useMayLeave(){
  const guards=useContext(NavigationGuards);
  return (except?:symbol)=>!guards||mayLeave(guards,except);
}
