// AI translates intent only; this output is never a route or an automatic search.
export async function interpretRequest(text,feed,validateConstraints) {
  const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
  if(!account||!token) return {available:false,message:'Natural-language preferences will be available when the server AI credentials are configured. All trip controls work now.'};
  if(typeof text!=='string'||!text.trim()||text.length>500)throw new Error('Describe your preferences in 1–500 characters.');
  const names=[...new Set(feed.stops.map(s=>s.name))];
  const prompt=`Convert a Debrecen rider preference into JSON only. Allowed fields: requiredLine (exact line name or empty string), viaName (exact stop name where the rider must transfer, or empty string), maxWalk (integer metres 0..2000), maxTransfers (integer 0..3), extraMinutes (integer 0..10), preferLessWalking (boolean). Omit unspecified fields. Do not invent stops, addresses, timings or routes. Reject unsupported intent with {"unsupported":true}. Lines: ${JSON.stringify([...new Set(feed.routes.map(r=>r.name))])}. Stops: ${JSON.stringify(names)}.`;
  const model=process.env.CLOUDFLARE_AI_MODEL||'@cf/meta/llama-3.1-8b-instruct-fast';
  const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${model}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({messages:[{role:'system',content:prompt},{role:'user',content:text}],max_tokens:250,temperature:0}),signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw new Error('The preference service is unavailable. Use the trip controls below.');
  const data=await response.json();const raw=data.result?.response;
  let obj; try{obj=JSON.parse(raw.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));}catch{throw new Error('Could not read the suggested preferences. Use the trip controls.');}
  if(!obj||typeof obj!=='object'||Array.isArray(obj)||obj.unsupported)throw new Error('That request is outside the supported preferences. Choose a line, transfer stop, walking limit or extra time.');
  const allowed=['requiredLine','viaName','maxWalk','maxTransfers','extraMinutes','preferLessWalking'];
  if(Object.keys(obj).some(k=>!allowed.includes(k)))throw new Error('The suggested preferences were invalid. Use the trip controls.');
  if(obj.viaName!==undefined){if(typeof obj.viaName!=='string')throw new Error('Invalid transfer stop.');const stop=feed.stops.find(s=>s.name===obj.viaName);if(obj.viaName&&!stop)throw new Error('The suggested stop is not in this timetable.');obj.via=stop?.id||'';delete obj.viaName;}
  if(obj.preferLessWalking!==undefined&&typeof obj.preferLessWalking!=='boolean')throw new Error('Invalid walking preference.');
  validateConstraints(obj);
  return {available:true,constraints:obj,message:'Review the highlighted preferences, then find trips.'};
}
