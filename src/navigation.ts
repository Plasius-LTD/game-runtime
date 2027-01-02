import { actorRecord as own, actorFields as exact, actorKey as key, actorCount as count } from "./actor-evidence.js";
import { canonicalActorData as canonical } from "./actor-data.js";

const MAX_CELLS = 4096, MAX_EDGES = 16384, MAX_AREA = 16384, MAX_PATH = 2048;
const MAX_MM = 1_000_000_000, MAX_COORDINATE = 1_000_000;
class NavigationCapacity extends Error {}
const signed = (v: unknown, max = MAX_MM): v is number => typeof v === "number" && Number.isSafeInteger(v) && Math.abs(v) <= max;
const positive = (v: unknown, max: number): v is number => count(v) && v > 0 && v <= max;
const id = (p: NavigationCoordinate) => p.x + ":" + p.z;
const edgeId = (a: NavigationCoordinate, b: NavigationCoordinate) => id(a) + ">" + id(b);
const directions = [[-1,0],[0,-1],[0,1],[1,0]] as const;

/** Host grid centre address. Positions are integer millimetres, not inferred physics. */
export interface NavigationCoordinate { x: number; z: number }
/** Explicitly loaded terrain tile in the authenticated local snapshot. */
export interface NavigationTile { id: string; revision: string; loaded: boolean }
/** Support/occupancy evidence for one cell; absent cells are unknown. */
export interface NavigationCell extends NavigationCoordinate {
  tileId: string; status: "walkable" | "blocked" | "unknown";
  heightMm: number | null; supportRef: string | null; occupancyRef: string | null;
}
/** Independently cleared or blocked directional swept edge; absent edge is
 * unknown. Matching profile, world revisions and both support references are
 * mandatory. A clear edge is not derived merely from clear endpoint cells. */
export interface NavigationEdge {
  from: NavigationCoordinate; to: NavigationCoordinate; status: "clear" | "blocked";
  proofRef: string; geometryRevision: string; occupancyRevision: string; profileRef: string;
  sweptRadiusMm: number; fromSupportRef: string; toSupportRef: string;
}
/** Existing host mobility policy, not a default movement balance. */
export interface NavigationMobilityProfile { id: string; radiusMm: number; maxStepUpMm: number; maxStepDownMm: number }
/** Authenticated current local occupancy, support and exact edge snapshot.
 * A closed boundary is an independently known obstruction; otherwise edges
 * outside the loaded search domain are unknown. */
export interface LocalNavigationSnapshot {
  worldId: string; instanceRef: string; geometryRevision: string; occupancyRevision: string;
  profile: NavigationMobilityProfile;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number; boundary: "closed" | "unknown" };
  originMm: { x: number; z: number }; cellSizeMm: number;
  tiles: NavigationTile[]; cells: NavigationCell[]; edges: NavigationEdge[];
}
/** Caller is the authenticated current game host, never an agent/model/client.
 * Eligible endpoint choices are world-owned; the selector cannot discover
 * hidden destinations, load tiles, enlarge a grant, or invent support. */
export interface LocalNavigationRequest {
  enabled: boolean;
  snapshot: LocalNavigationSnapshot;
  start: NavigationCoordinate;
  target: { worldId: string; instanceRef: string; geometryRevision: string; occupancyRevision: string;
    reference: string; eligibleCells: NavigationCoordinate[] };
  limits: { maxCells: number; maxEdges: number; maxVisited: number; maxPathCells: number };
}
/** Exact detached route segment endpoint and its admitted source references. */
export interface NavigationWaypoint extends NavigationCoordinate {
  positionMm: [number, number, number]; tileId: string; tileRevision: string;
  supportRef: string; occupancyRef: string; incomingEdgeRef: string | null;
}
/** Inert deterministic proposal, not an execution decision or a receipt. */
export interface PreparedLocalNavigation {
  status: "prepared"; worldId: string; instanceRef: string; geometryRevision: string;
  occupancyRevision: string; profile: NavigationMobilityProfile; targetRef: string;
  path: NavigationWaypoint[];
}
/** Missing data is unknown, never silently treated as a safe or blocked path. */
export type LocalNavigationResult = PreparedLocalNavigation | { status: "disabled" | "invalid" | "blocked" | "unknown" | "deferred" };
/** Current route must still match exact retained preparation before execution. */
export type LocalNavigationRevalidation = LocalNavigationResult | { status: "stale" };

/** Bounded pure JSON detachment for a larger graph than one game checkpoint.
 * Reject accessors/custom classes/symbols/sparse arrays without invoking them. */
function copy<T>(raw:T):T {
  let remaining = 500_000, remainingBytes = 8 * 1024 * 1024;
  function charge(bytes:number){remainingBytes-=bytes;if(remainingBytes<0)throw new NavigationCapacity();}
  const active = new Set<object>();
  function visit(v:unknown,depth:number):void {
    if(--remaining < 0) throw new NavigationCapacity();
    if(depth>12) throw new TypeError();
    if(v===null||typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v)){charge(32);return;}
    if(typeof v==="string"){if(v.length>512)throw new NavigationCapacity();charge(6*v.length+2);return;}
    if(typeof v!=="object"||active.has(v))throw new TypeError();
    const array=Array.isArray(v),prototype=Object.getPrototypeOf(v);
    if(array?prototype!==Array.prototype:prototype!==Object.prototype&&prototype!==null)throw new TypeError();
    const descriptors=Object.getOwnPropertyDescriptors(v), names=Object.keys(descriptors);
    if(names.length>(array?MAX_EDGES+1:32))throw new NavigationCapacity();
    if(Object.getOwnPropertySymbols(v).length||array&&names.length!==v.length+1)throw new TypeError();
    active.add(v);
    for(const [name,d] of Object.entries(descriptors)){
      if(array&&name==="length")continue;
      if(name.length>512)throw new NavigationCapacity();charge(6*name.length+4);
      if(!d.enumerable||!Object.hasOwn(d,"value")||array&&(!/^(0|[1-9][0-9]*)$/.test(name)||Number(name)>=v.length))throw new TypeError();
      visit(d.value,depth+1);
    }
    active.delete(v);
  }
  visit(raw,0);
  const json=JSON.stringify(raw);
  if(new TextEncoder().encode(json).byteLength>8*1024*1024)throw new NavigationCapacity();
  return JSON.parse(json) as T;
}
function coordinate(v:unknown):v is NavigationCoordinate {
  return own(v)&&exact(v,["x","z"])&&signed(v.x,MAX_COORDINATE)&&signed(v.z,MAX_COORDINATE);
}
function inBounds(s:LocalNavigationSnapshot,p:NavigationCoordinate):boolean {
  return p.x>=s.bounds.minX&&p.x<=s.bounds.maxX&&p.z>=s.bounds.minZ&&p.z<=s.bounds.maxZ;
}
function sameScope(s:LocalNavigationSnapshot,v:{worldId:string;instanceRef:string;geometryRevision:string;occupancyRevision:string}):boolean {
  return s.worldId===v.worldId&&s.instanceRef===v.instanceRef&&s.geometryRevision===v.geometryRevision&&s.occupancyRevision===v.occupancyRevision;
}
function physical(s:LocalNavigationSnapshot,p:NavigationCoordinate):[number,number] {
  const x=s.originMm.x+p.x*s.cellSizeMm,z=s.originMm.z+p.z*s.cellSizeMm;
  if(!signed(x)||!signed(z))throw new TypeError();
  return [x,z];
}
function checked(raw:unknown) {
  const r=copy(raw) as LocalNavigationRequest;
  if(!own(r)||!exact(r,["enabled","snapshot","start","target","limits"])||typeof r.enabled!=="boolean"
    ||!own(r.snapshot)||!own(r.target)||!own(r.limits)||!coordinate(r.start))throw new TypeError();
  const {snapshot:s,target:t,limits:l}=r;
  if(!exact(l,["maxCells","maxEdges","maxVisited","maxPathCells"])||!positive(l.maxCells,MAX_CELLS)||!positive(l.maxEdges,MAX_EDGES)
    ||!positive(l.maxVisited,MAX_CELLS)||!positive(l.maxPathCells,MAX_PATH)
    ||!exact(s,["worldId","instanceRef","geometryRevision","occupancyRevision","profile","bounds","originMm","cellSizeMm","tiles","cells","edges"])
    ||![s.worldId,s.instanceRef,s.geometryRevision,s.occupancyRevision].every(key)||!own(s.profile)||!own(s.bounds)||!own(s.originMm))throw new TypeError();
  const p=s.profile,b=s.bounds;
  if(!exact(p,["id","radiusMm","maxStepUpMm","maxStepDownMm"])||!key(p.id)||!positive(p.radiusMm,10000)
    ||!count(p.maxStepUpMm)||p.maxStepUpMm>10000||!count(p.maxStepDownMm)||p.maxStepDownMm>10000
    ||!exact(b,["minX","maxX","minZ","maxZ","boundary"])||![b.minX,b.maxX,b.minZ,b.maxZ].every(v=>signed(v,MAX_COORDINATE))
    ||b.minX>b.maxX||b.minZ>b.maxZ||(b.maxX-b.minX+1)*(b.maxZ-b.minZ+1)>MAX_AREA||!["closed","unknown"].includes(b.boundary)
    ||!exact(s.originMm,["x","z"])||!signed(s.originMm.x)||!signed(s.originMm.z)||!positive(s.cellSizeMm,10000)
    ||!Array.isArray(s.tiles)||s.tiles.length>MAX_CELLS||!Array.isArray(s.cells)||s.cells.length>MAX_CELLS||!Array.isArray(s.edges)||s.edges.length>MAX_EDGES
    ||!inBounds(s,r.start)||!exact(t,["worldId","instanceRef","geometryRevision","occupancyRevision","reference","eligibleCells"])
    ||!sameScope(s,t)||!key(t.reference)||!Array.isArray(t.eligibleCells)||t.eligibleCells.length<1||t.eligibleCells.length>64
    ||!t.eligibleCells.every(c=>coordinate(c)&&inBounds(s,c))||new Set(t.eligibleCells.map(id)).size!==t.eligibleCells.length)throw new TypeError();
  physical(s,{x:b.minX,z:b.minZ});physical(s,{x:b.maxX,z:b.maxZ});
  if(s.cells.length>l.maxCells||s.edges.length>l.maxEdges)throw new NavigationCapacity();
  const tiles=new Map<string,NavigationTile>(),cells=new Map<string,NavigationCell>(),edges=new Map<string,NavigationEdge>();
  for(const tile of s.tiles){
    if(!own(tile)||!exact(tile,["id","revision","loaded"])||!key(tile.id)||!key(tile.revision)||typeof tile.loaded!=="boolean"||tiles.has(tile.id))throw new TypeError();
    tiles.set(tile.id,tile);
  }
  for(const c of s.cells){
    if(!own(c)||!exact(c,["x","z","tileId","status","heightMm","supportRef","occupancyRef"])||!coordinate({x:c.x,z:c.z})||!inBounds(s,c)
      ||!key(c.tileId)||cells.has(id(c)))throw new TypeError();
    const tile=tiles.get(c.tileId);
    if(!tile)throw new TypeError();
    if(c.status==="walkable"){
      if(!tile.loaded||!signed(c.heightMm)||!key(c.supportRef)||!key(c.occupancyRef))throw new TypeError();
    }else if(c.status==="blocked"){
      if(!tile.loaded||c.heightMm!==null||c.supportRef!==null||!key(c.occupancyRef))throw new TypeError();
    }else if(c.status!=="unknown"||c.heightMm!==null||c.supportRef!==null||c.occupancyRef!==null)throw new TypeError();
    cells.set(id(c),c);
  }
  for(const e of s.edges){
    if(!own(e)||!exact(e,["from","to","status","proofRef","geometryRevision","occupancyRevision","profileRef","sweptRadiusMm","fromSupportRef","toSupportRef"])
      ||!coordinate(e.from)||!coordinate(e.to)||Math.abs(e.from.x-e.to.x)+Math.abs(e.from.z-e.to.z)!==1
      ||!["clear","blocked"].includes(e.status)||!key(e.proofRef)||e.geometryRevision!==s.geometryRevision||e.occupancyRevision!==s.occupancyRevision
      ||e.profileRef!==p.id||e.sweptRadiusMm!==p.radiusMm||edges.has(edgeId(e.from,e.to)))throw new TypeError();
    const from=cells.get(id(e.from)),to=cells.get(id(e.to));
    if(!from||!to||from.status!=="walkable"||to.status!=="walkable"||e.fromSupportRef!==from.supportRef||e.toSupportRef!==to.supportRef)throw new TypeError();
    const rise=to.heightMm!-from.heightMm!;
    if(e.status==="clear"&&(rise>p.maxStepUpMm||rise < -p.maxStepDownMm))throw new TypeError();
    edges.set(edgeId(e.from,e.to),e);
  }
  return {r,tiles,cells,edges};
}
/** Pure shortest cardinal-edge route over the host's known local snapshot.
 * Fixed tie ordering, whole-request work limits, no speculative missing data,
 * no path execution, time advance, provider calls or authority. */
export function selectLocalNavigation(raw:unknown):LocalNavigationResult {
  try{
    const {r,tiles,cells,edges}=checked(raw),s=r.snapshot;
    if(!r.enabled)return {status:"disabled"};
    const start=cells.get(id(r.start));
    if(!start||start.status==="unknown")return {status:"unknown"};
    if(start.status==="blocked")return {status:"blocked"};
    const targets=new Set(r.target.eligibleCells.map(id));
    if([...targets].every(t=>cells.get(t)?.status==="blocked"))return {status:"blocked"};
    const queue=[start],previous=new Map<string,{before:string|null;edge:NavigationEdge|null}>([[id(start),{before:null,edge:null}]]);
    let unknown=false;
    for(let i=0;i<queue.length;i++){
      const current=queue[i]!, currentId=id(current);
      if(targets.has(currentId)){
        const path:NavigationWaypoint[]=[];
        let next:string|null=currentId;
        while(next!==null){
          if(path.length===r.limits.maxPathCells)return {status:"deferred"};
          const c=cells.get(next)!,v:{before:string|null;edge:NavigationEdge|null}=previous.get(next)!;
          const tile=tiles.get(c.tileId)!,[x,z]=physical(s,c);
          path.push({x:c.x,z:c.z,positionMm:[x,c.heightMm!,z],tileId:tile.id,tileRevision:tile.revision,
            supportRef:c.supportRef!,occupancyRef:c.occupancyRef!,incomingEdgeRef:v.edge?.proofRef??null});
          next=v.before;
        }
        return {status:"prepared",worldId:s.worldId,instanceRef:s.instanceRef,geometryRevision:s.geometryRevision,
          occupancyRevision:s.occupancyRevision,profile:s.profile,targetRef:r.target.reference,path:path.reverse()};
      }
      for(const [dx,dz] of directions){
        const n={x:current.x+dx,z:current.z+dz};
        if(!inBounds(s,n)){if(s.bounds.boundary==="unknown")unknown=true;continue;}
        const nid=id(n),cell=cells.get(nid);
        if(!cell||cell.status==="unknown"){unknown=true;continue;}
        if(cell.status==="blocked"||previous.has(nid))continue;
        const edge=edges.get(edgeId(current,cell));
        if(!edge){unknown=true;continue;}
        if(edge.status==="blocked")continue;
        if(previous.size>=r.limits.maxVisited)return {status:"deferred"};
        previous.set(nid,{before:currentId,edge});queue.push(cell);
      }
    }
    return {status:unknown?"unknown":"blocked"};
  }catch(e){return {status:e instanceof NavigationCapacity?"deferred":"invalid"};}
}
/** Recompute current inert proposal and compare exact route/evidence. The host
 * still authenticates the retained previous result and must sweep actual
 * movement again; this is no authorization, lease, or persistence receipt. */
export function revalidateLocalNavigation(raw:unknown,prior:unknown):LocalNavigationRevalidation {
  const now=selectLocalNavigation(raw);
  if(now.status!=="prepared")return now;
  try{return canonical(copy(prior))===canonical(now)?now:{status:"stale"};}
  catch{return {status:"stale"};}
}
