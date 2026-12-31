import {test} from 'node:test';import assert from 'node:assert/strict';
import {createRecordCache} from '../server/record-cache.js';
test('durable cache bounds serialized bytes and refreshes access order',()=>{
 const cache=createRecordCache({persistent:true,maxBytes:40});
 cache.set('a',{text:'aaaa'});cache.set('b',{text:'bbbb'});cache.get('a');cache.set('c',{text:'cccc'});
 assert.equal(cache.has('b'),false);assert.equal(cache.has('a'),true);assert.ok(cache.bytes<=40);
 cache.set('a',{text:'x'.repeat(100)});assert.equal(cache.has('a'),false);assert.ok(cache.bytes<=40);
});
test('nonpersistent records keep count policy without byte eviction',()=>{
 const cache=createRecordCache({maxBytes:1,maxEntries:2});cache.set('a',{text:'large'});assert.equal(cache.get('a').text,'large');cache.set('b',{});cache.set('c',{});assert.equal(cache.has('a'),false);assert.equal(cache.size,2);
});
