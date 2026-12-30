"""One-off preparation: pip install osmium; no Python dependency at runtime.
Read a regional Geofabrik .osm.pbf and emit an Overpass-compatible city export.
Only city nodes are retained in memory; no country-wide geometry index is built.
"""
import json,sys
from datetime import datetime,timezone
import osmium
S,W,N,E=47.43,21.48,47.66,21.79
def labelled(tags):
 return 'name' in tags or 'brand' in tags or 'operator' in tags and any(k in tags for k in ['amenity','shop','leisure','tourism','industrial','man_made','office','craft','landuse','building'])
class Extract(osmium.SimpleHandler):
 def __init__(self):
  super().__init__();self.nodes={};self.ways={};self.elements=[]
 def node(self,n):
  if n.location.valid() and S<=n.location.lat<=N and W<=n.location.lon<=E:
   self.nodes[n.id]=(n.location.lat,n.location.lon)
   if labelled(n.tags):self.elements.append({'type':'node','id':n.id,'lat':n.location.lat,'lon':n.location.lon,'tags':dict(n.tags)})
 def way(self,w):
  coords=[self.nodes[n.ref] for n in w.nodes if n.ref in self.nodes]
  if not coords:return
  bounds=(min(c[0] for c in coords),min(c[1] for c in coords),max(c[0] for c in coords),max(c[1] for c in coords));self.ways[w.id]=bounds
  if labelled(w.tags):self.add('way',w.id,dict(w.tags),bounds)
 def relation(self,r):
  if not labelled(r.tags) or r.tags.get('type') in ['route','route_master','boundary','restriction']:return
  boxes=[self.ways[m.ref] for m in r.members if m.type=='w' and m.ref in self.ways]
  if not boxes:return
  self.add('relation',r.id,dict(r.tags),(min(b[0] for b in boxes),min(b[1] for b in boxes),max(b[2] for b in boxes),max(b[3] for b in boxes)))
 def add(self,typ,ident,tags,b):
  self.elements.append({'type':typ,'id':ident,'tags':tags,'center':{'lat':(b[0]+b[2])/2,'lon':(b[1]+b[3])/2}})
reader=osmium.io.Reader(sys.argv[1]);stamp=reader.header().get('osmosis_replication_timestamp') or None;reader.close()
h=Extract();h.apply_file(sys.argv[1]);json.dump({'source':'Geofabrik Hungary regional extract','osm3s':{'timestamp_osm_base':stamp},'extractedAt':datetime.now(timezone.utc).isoformat(),'elements':h.elements},sys.stdout,ensure_ascii=False)
