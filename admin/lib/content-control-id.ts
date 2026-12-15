/** Stable, unambiguous DOM ids shared by list forms and preview navigation. */
export function contentListCellID(listID:string,rowID:string,field:string){
 return `${listID}:row:${encodeURIComponent(rowID)}:field:${encodeURIComponent(field)}`;
}
