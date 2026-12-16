// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { supabase } from '@/integrations/supabase/client';

export const CHANGE_PAGE_SIZE = 50;
export const IDENTITY_FIELDS = ['employee_name', 'badge_number', 'national_id'];
export const CHANGE_FIELDS = [['all','All'],['employee_name','Name'],['badge_number','Badge'],['national_id','National ID'],['status','Status'],['location','Location'],['key_lock','Key lock'],['other','Other']] as const;
const FIELD_LABELS: Record<string,string> = {employee_name:'Name',badge_number:'Badge',national_id:'National ID',key_lock:'Key lock',category:'Category',shared:'Shared locker',sharer:'Sharer',spare_key_status:'Spare key',custom_status:'Custom status',work_location:'Work location',batch_intake:'Batch intake',row_label:'Row',unit_type:'Unit type',locker_number:'Locker number'};
export const fieldLabel = (field: string) => FIELD_LABELS[field] ?? field;
export function maskedHistoryValue(value: string | null) {
  if (!value?.trim() || value === '(empty)') return '(empty)';
  if (/^\*{6}\d{4}(?: \(changed\))?$/.test(value)) return value.replace(' (changed)','');
  const digits = value.replace(/\D/g, '');
  if (!digits) return '(empty)';
  return digits.length <= 4 ? '*'.repeat(digits.length) : `******${digits.slice(-4)}`;
}
export type LockerChange = {id:string; locker_id:string|null;locker_number:string;changed_at:string;changed_by:string|null;changed_by_email:string|null;field:string;old_value:string|null;new_value:string|null;source:string;action:string};
export type ChangePage = {rows:LockerChange[];total:number};
export type ChangeFilters = {search:string;field:string;admin:string;from:string|null;before:string|null;lockerId?:string;recent?:boolean};
export async function fetchChanges(filters:ChangeFilters,offset:number,before=filters.before):Promise<ChangePage> {
  const {data,error} = await supabase.rpc('search_locker_changes', {_search:filters.search,_field:filters.field,_admin:filters.admin,_offset:offset,...(filters.from?{_from:filters.from}:{}),...(before?{_before:before}:{}),...(filters.lockerId?{_locker_id:filters.lockerId}:{}),_recent:filters.recent??false});
  if(error) throw new Error(error.message);
  return data as unknown as ChangePage;
}
export function historyValue(row:LockerChange,key:'old_value'|'new_value') {
  const value=row[key];
  if(row.field!=='national_id') return value??'(empty)';
  // Defense in depth: even an unexpected legacy response cannot reveal an ID.
  return maskedHistoryValue(value)+(value?.includes('(changed)')?' (changed)':'');
}
export function changeExport(row:LockerChange) {
  return {When:row.changed_at,Locker:row.locker_number,Field:fieldLabel(row.field),Old:historyValue(row,'old_value'),New:historyValue(row,'new_value'),'Changed by':row.changed_by_email??row.changed_by??'System',Source:row.source};
}