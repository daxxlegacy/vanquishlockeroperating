// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
import { describe,it } from 'node:test';
import { strict as assert } from 'node:assert';
import { changeExport,historyValue,maskedHistoryValue,CHANGE_PAGE_SIZE,type LockerChange } from './locker-change-log';
describe('locker change privacy rules',()=>{
 it('masks a full national ID to six stars and last four digits',()=>assert.equal(maskedHistoryValue('991122-33-4567'),'******4567'));
 it('marks blank national IDs empty',()=>assert.equal(maskedHistoryValue(null),'(empty)'));
 it('does not reveal an entire short ID',()=>assert.equal(maskedHistoryValue('1234'),'****'));
 it('keeps masked suffix and changed note in export',()=>{
  const row:LockerChange={id:'1',locker_id:null,locker_number:'1A',changed_at:'2026-12-07',changed_by:null,changed_by_email:'admin@example.com',field:'national_id',old_value:'******4567',new_value:'******4567 (changed)',source:'app',action:'update'};
  assert.equal(historyValue(row,'new_value'),'******4567 (changed)');
  assert.equal(changeExport({...row,old_value:'991122334567'}).Old,'******4567');
 });
 it('uses 50 rows per page',()=>assert.equal(CHANGE_PAGE_SIZE,50));
});