import test from 'node:test';import assert from 'node:assert/strict';import {groundIntent,hasStatedOrigin} from '../server/intent-grounding.js';import {explicitIntent} from '../server/explicit-intent.js';
const prompt='I want to go to nagyallomas. How can I get there while taking two tram rides?';
test('destination-only request cannot manufacture a Debrecen origin or reuse the destination as origin',()=>{for(const fromQuery of ['Debrecen','Debreceni Erőmű','Nagyállomás']){const d=groundIntent({fromQuery,toQuery:'Nagyállomás'},prompt);assert.equal(d.fromQuery,undefined);assert.equal(d.toQuery,'Nagyállomás');}});
test('explicit and shorthand origins remain inferable',()=>{for(const text of ['From Campus Hotel to Nagyállomás','I am at Campus Hotel and want to go to Nagyállomás','Campus Hotel to Nagyállomás','Campus Hoteltől Nagyállomásig'])assert.equal(hasStatedOrigin('Campus Hotel',text),true,text);});
test('taking two tram rides means exactly two boardings',()=>{const d=explicitIntent(prompt);assert.equal(d.minTramRides,2);assert.equal(d.maxTramRides,2);});

test('natural origin statements and translated university names survive grounding',()=>{
 const text='I want to go to the university of debrecen main campus. my starting point is campus hotel. I want to take at least one tram on my way there';
 const intent=groundIntent({fromQuery:'Campus Hotel',fromEvidence:'my starting point is campus hotel',toQuery:'Debreceni Egyetem'},text);
 assert.equal(intent.fromQuery,'Campus Hotel');assert.equal(intent.toQuery,'Debreceni Egyetem');
 assert.equal(hasStatedOrigin('Campus Hotel',text),true);
});
test('quoted origin evidence supports varied language without accepting invented evidence',()=>{
 for(const [text,evidence] of [
 ['The place I am setting off from will be Campus Hotel, and I need Egyetem.','The place I am setting off from will be Campus Hotel'],
 ['Az indulási helyem a Campus Hotel, az úti célom az Egyetem.','Az indulási helyem a Campus Hotel']
 ])assert.equal(groundIntent({fromQuery:'Campus Hotel',fromEvidence:evidence},text).fromQuery,'Campus Hotel');
 assert.equal(groundIntent({fromQuery:'Campus Hotel',fromEvidence:'I am starting from Campus Hotel'},'Please go to Campus Hotel').fromQuery,undefined);
});
