// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { useEffect, useId, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Download, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/TablePagination';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/integrations/supabase/client';
import { formatDateTime } from '@/lib/format-date';
import { CHANGE_FIELDS, CHANGE_PAGE_SIZE, IDENTITY_FIELDS, changeExport, fetchChanges, fieldLabel, historyValue, type LockerChange } from '@/lib/locker-change-log';
import { toast } from 'sonner';

type Props = {lockerId?:string;recent?:boolean;onOpenLocker?:(id:string)=>void};
export function LockerChangeHistory(props:Props) {
 const [client]=useState(()=>new QueryClient());
 return <QueryClientProvider client={client}><HistoryContent {...props}/></QueryClientProvider>;
}
function HistoryContent({lockerId,recent=false,onOpenLocker}:Props) {
 const {role,user}=useAuth();
 const id=useId();
 const [search,setSearch]=useState(''); const [field,setField]=useState('all'); const [admin,setAdmin]=useState('all');
 const [from,setFrom]=useState('');const [to,setTo]=useState('');const [page,setPage]=useState(1);
 const [exporting,setExporting]=useState(false);
 const [debounced,setDebounced]=useState('');
 useEffect(()=>{const t=setTimeout(()=>setDebounced(search.trim()),250);return ()=>clearTimeout(t);},[search]);
 const invalid=!!from&&!!to&&from>to;
 const start=from?new Date(`${from}T00:00:00`).toISOString():null;
 const end=to?(()=>{const d=new Date(`${to}T00:00:00`);d.setDate(d.getDate()+1);return d.toISOString();})():null;
 const filters={search:debounced,field,admin,from:start,before:end,...(lockerId?{lockerId}:{}),recent};
 const query=useQuery({queryKey:['locker-changes',user?.id,lockerId,recent,debounced,field,admin,from,to,page],queryFn:()=>fetchChanges(filters,(page-1)*CHANGE_PAGE_SIZE),enabled:role==='admin'&&!invalid,retry:false});
 const admins=useQuery({queryKey:['locker-change-admins',user?.id],queryFn:async()=>{const {data,error}=await supabase.rpc('locker_change_admins');if(error)throw error;return data??[];},enabled:role==='admin'&&!recent&&!lockerId});
 if(role!=='admin') return null;
 const rows=query.data?.rows??[];
 const exportRows=async(format:'xlsx'|'csv')=>{
  setExporting(true);
  try {
   const cutoff=end&&end<new Date().toISOString()?end:new Date().toISOString();
   const values:ReturnType<typeof changeExport>[]=[];
   for(let offset=0;;offset+=CHANGE_PAGE_SIZE){const batch=await fetchChanges({...filters,search:search.trim()},offset,cutoff);values.push(...batch.rows.map(changeExport));if(!batch.rows.length||offset+batch.rows.length>=batch.total)break;}
   const XLSX=await import('xlsx');const sheet=XLSX.utils.json_to_sheet(values);
   if(format==='xlsx'){const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Locker changes');XLSX.writeFile(book,'locker-change-history.xlsx');}
   else {const url=URL.createObjectURL(new Blob([XLSX.utils.sheet_to_csv(sheet)],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download='locker-change-history.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
   toast.success(`Exported ${values.length} changes`);
  } catch(e){toast.error(e instanceof Error?e.message:'Export failed');}finally{setExporting(false);}
 };
 const lockerButton=(r:LockerChange)=>onOpenLocker&&r.locker_id?<Button variant="link" size="sm" className="h-auto p-0 font-mono" onClick={()=>{if(r.locker_id)onOpenLocker(r.locker_id);}}>{r.locker_number}</Button>:<span className="font-mono">{r.locker_number}</span>;
 const tag=(r:LockerChange)=><Badge variant="outline" className={IDENTITY_FIELDS.includes(r.field)?'border-info/30 bg-info/10 text-info':''}>{fieldLabel(r.field)}</Badge>;
 return <section className="min-w-0 space-y-3" aria-label={recent?'Recent identity changes':'Locker change history'}>
  <div className="flex flex-wrap justify-between items-center gap-2"><h3 className="text-sm font-semibold">{recent?'Recent changes':lockerId?'Change history':'Locker Change History'}</h3><div className="flex gap-1">{!recent&&<><Button size="sm" variant="outline" disabled={exporting||invalid||query.isPending} onClick={()=>exportRows('xlsx')}><Download className="h-4 w-4 mr-1"/>Excel</Button><Button size="sm" variant="outline" disabled={exporting||invalid||query.isPending} onClick={()=>exportRows('csv')}><Download className="h-4 w-4 mr-1"/>CSV</Button></>}<Button size="icon" variant="ghost" aria-label="Refresh locker history" title="Refresh locker history" disabled={query.isFetching} onClick={()=>{query.refetch();admins.refetch();}}><RefreshCw className="h-4 w-4"/></Button></div></div>
  {!recent&&<><Input aria-label="Search locker changes" placeholder="Locker, name, badge or admin" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/><div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
   <div className="min-w-0 space-y-1"><Label>Field</Label><Select value={field} onValueChange={v=>{setField(v);setPage(1);}}><SelectTrigger aria-label="History field"><SelectValue/></SelectTrigger><SelectContent>{CHANGE_FIELDS.map(([value,label])=><SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
   {!lockerId&&<div className="min-w-0 space-y-1"><Label>Admin</Label><Select value={admin} onValueChange={v=>{setAdmin(v);setPage(1);}}><SelectTrigger aria-label="History admin"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">All</SelectItem>{(admins.data??[]).map(email=><SelectItem key={email} value={email}>{email}</SelectItem>)}</SelectContent></Select></div>}
   <div className="min-w-0 space-y-1"><Label htmlFor={`${id}-from`}>From</Label><Input id={`${id}-from`} type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></div><div className="min-w-0 space-y-1"><Label htmlFor={`${id}-to`}>To</Label><Input id={`${id}-to`} type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1);}}/></div>
  </div></>}
  {invalid?<p role="alert" className="text-destructive text-sm">From must be on or before To.</p>:query.isError?<p role="alert" className="text-destructive text-sm">Could not load change history. Please refresh.</p>:query.isPending?<p className="text-muted-foreground text-sm py-4">Loading…</p>:rows.length===0?<p className="text-muted-foreground text-sm py-4">No matching changes</p>:<div className="max-h-[32rem] overflow-auto">
   <div className="hidden md:block"><Table><TableHeader><TableRow>{['When','Locker','Field','Old → New','Changed by','Source'].map(h=><TableHead key={h} className="whitespace-nowrap">{h}</TableHead>)}</TableRow></TableHeader><TableBody>{rows.map(r=><TableRow key={r.id}><TableCell className="text-xs whitespace-nowrap">{formatDateTime(r.changed_at)}</TableCell><TableCell>{lockerButton(r)}</TableCell><TableCell>{tag(r)}</TableCell><TableCell className="text-xs min-w-40 max-w-80 break-words whitespace-normal">{historyValue(r,'old_value')} → {historyValue(r,'new_value')}</TableCell><TableCell className="text-xs break-all">{r.changed_by_email??r.changed_by??'System'}</TableCell><TableCell className="text-xs">{r.source}</TableCell></TableRow>)}</TableBody></Table></div>
   <div className="md:hidden divide-y">{rows.map(r=><div key={r.id} className="py-3 space-y-1 text-xs"><div className="flex items-center justify-between gap-2">{lockerButton(r)}{tag(r)}</div><p className="break-words">{historyValue(r,'old_value')} → {historyValue(r,'new_value')}</p><p className="text-muted-foreground break-all">{r.changed_by_email??r.changed_by??'System'} · {r.source}</p><p className="text-muted-foreground">{formatDateTime(r.changed_at)}</p></div>)}</div>
  </div>}
  {!recent&&<TablePagination page={page} pageSize={CHANGE_PAGE_SIZE} total={invalid?0:query.data?.total??0} loading={query.isFetching} onPageChange={setPage} label="changes"/>}
 </section>;
}