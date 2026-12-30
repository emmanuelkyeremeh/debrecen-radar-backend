import test from 'node:test';import assert from 'node:assert/strict';import {inferPlace} from '../server/place-inference.js';
test('street variants infer the exact DKV stop ahead of duplicate street results',()=>{const choices=[{label:'Debrecen, Vincellér utca',value:'stop'},{label:'Vincellér utca',address:'4031, Debrecen',value:{lat:47.52,lon:21.6}},{label:'Vincellér utca',address:'Derék utca, Debrecen',value:{lat:47.52,lon:21.6}}];assert.equal(inferPlace('Vincellér út',choices).value,'stop');});

test('an unrelated campus cannot be substituted for a hotel because one word overlaps',()=>{
 assert.equal(inferPlace('Campus Hotel',[{label:'Ótemető utcai Campus',value:{lat:47.53,lon:21.64}}]),null);
});

test('English Great Church resolves to its Hungarian named place without accepting unrelated matches',()=>{
 assert.equal(inferPlace('the Great Church',[{label:'Református nagytemplom',value:'church'}]).value,'church');
});
