"use client";
import {useEffect} from "react";
import {PreviewInspector} from "./preview-inspector";

export function StudioInspector({origin,resource}:{origin:string;resource:string}){
  useEffect(()=>{
    // Only the loopback designer which started this development server can
    // receive this signal. The normal admin preview uses its own inspector.
    if(window.parent!==window){
      window.parent.postMessage({type:"commerce:studio-ready",resourceId:resource},origin);
    }
  },[origin,resource]);
  return <PreviewInspector adminOrigin={origin} resourceId={resource}/>;
}
