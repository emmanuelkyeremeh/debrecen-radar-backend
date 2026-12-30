import {explicitIntent} from './explicit-intent.js';
// Only exact, unambiguous edits bypass AI; ordinary conversational text goes to the model.
export function readLocalIntent(text){
 const s=text.trim().toLowerCase().replace(/[.!]+$/,'');let m;
 if((m=s.match(/^(?:actually,?\s*)?(?:maximum|max|at most|no more than) (\d) transfers?$/)))return +m[1]<=8?{maxTransfers:+m[1]}:null;
 if((m=s.match(/^(?:actually,?\s*)?(?:walk at most|maximum walking|max walk) (\d{1,4})\s*(?:m|metres|meters)$/)))return +m[1]<=2000?{maxWalk:+m[1]}:null;
 if((m=s.match(/^(?:allow|up to) (\d{1,3}) (?:extra minutes|minutes extra)$/)))return +m[1]<=10?{extraMinutes:+m[1]}:null;
 if(/^(?:actually,?\s*)?(?:get me there|arrive) by \d{1,2}(?::\d{2})?\s*(?:am|pm)?$/.test(s))return explicitIntent(text);
 if(s==='less walking'||s==='kevesebb gyaloglás')return {preferLessWalking:true};
 if(s==='direct only'||s==='no transfers'||s==='átszállás nélkül')return {maxTransfers:0};
 if(s==='trams only'||s==='tram only'||s==='csak villamos')return {allowedModes:['tram']};
 return null;
}
