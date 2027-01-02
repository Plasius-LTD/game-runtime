import { describe, expect, it } from "vitest";
import { selectLocalNavigation, revalidateLocalNavigation, type LocalNavigationRequest, type NavigationCell, type NavigationEdge } from "../src/index.js";

const cellId=(x:number,z:number)=>"cell-"+x+"-"+z;
function request():LocalNavigationRequest{
  const cells:NavigationCell[]=[],edges:NavigationEdge[]=[];
  for(let x=0;x<=4;x++)for(let z=0;z<=2;z++)cells.push({x,z,tileId:"tile",status:"walkable",heightMm:380,
    supportRef:"support-"+cellId(x,z),occupancyRef:"occupancy-"+cellId(x,z)});
  for(const from of cells)for(const to of cells)if(Math.abs(from.x-to.x)+Math.abs(from.z-to.z)===1)edges.push({from:{x:from.x,z:from.z},to:{x:to.x,z:to.z},
    status:"clear",proofRef:"edge-"+from.x+from.z+to.x+to.z,geometryRevision:"terrain-1",occupancyRevision:"occupancy-1",profileRef:"resident-body",
    sweptRadiusMm:380,fromSupportRef:from.supportRef!,toSupportRef:to.supportRef!});
  return {enabled:true,snapshot:{worldId:"world",instanceRef:"anchor",geometryRevision:"terrain-1",occupancyRevision:"occupancy-1",
    profile:{id:"resident-body",radiusMm:380,maxStepUpMm:550,maxStepDownMm:550},
    bounds:{minX:0,maxX:4,minZ:0,maxZ:2,boundary:"closed"},originMm:{x:1000,z:2000},cellSizeMm:500,
    tiles:[{id:"tile",revision:"tile-1",loaded:true}],cells,edges},
    start:{x:0,z:1},target:{worldId:"world",instanceRef:"anchor",geometryRevision:"terrain-1",occupancyRevision:"occupancy-1",reference:"market",eligibleCells:[{x:4,z:1}]},
    limits:{maxCells:64,maxEdges:128,maxVisited:64,maxPathCells:32}};
}
function select(r:LocalNavigationRequest){
  const s=selectLocalNavigation(r);if(s.status!=="prepared")throw Error(s.status);return s;
}
function block(r:LocalNavigationRequest,x:number,z:number){
  const i=r.snapshot.cells.findIndex(c=>c.x===x&&c.z===z),cell=r.snapshot.cells[i]!;
  r.snapshot.cells[i]={...cell,status:"blocked",heightMm:null,supportRef:null};
  r.snapshot.edges=r.snapshot.edges.filter(e=>!(e.from.x===x&&e.from.z===z||e.to.x===x&&e.to.z===z));
}
describe("host-admitted local navigation",()=>{
  it("selects shortest exact cardinal route and stable deterministic detour independent of input order",()=>{
    const r=request(),orig=structuredClone(r),straight=select(r);
    expect(straight.path.map(p=>[p.x,p.z])).toEqual([[0,1],[1,1],[2,1],[3,1],[4,1]]);
    expect(straight.path[0]).toMatchObject({positionMm:[1000,380,2500],tileRevision:"tile-1",incomingEdgeRef:null});
    expect(straight.path[1]).toMatchObject({positionMm:[1500,380,2500],incomingEdgeRef:"edge-0111"});
    expect(r).toEqual(orig);block(r,2,1);
    const detour=select(r);expect(detour.path).toHaveLength(7);expect(detour.path.some(p=>p.x===2&&p.z===1)).toBe(false);
    expect(detour.path.map(p=>[p.x,p.z])).toEqual([[0,1],[0,0],[1,0],[2,0],[3,0],[3,1],[4,1]]);
    r.snapshot.cells.reverse();r.snapshot.edges.reverse();
    expect(select(r)).toEqual(detour);expect(select(JSON.parse(JSON.stringify(r)))).toEqual(detour);
    expect(revalidateLocalNavigation(r,detour)).toEqual(detour);
    r.snapshot.edges.find(e=>e.proofRef===detour.path[1]!.incomingEdgeRef)!.proofRef="updated-proof";
    expect(revalidateLocalNavigation(r,detour).status).toBe("stale");
    expect(revalidateLocalNavigation(r,{...detour,path:[]}).status).toBe("stale");
  });
  it("never crosses missing cells, tiles or omitted collision edges",()=>{
    const r=request();r.snapshot.edges=[];expect(selectLocalNavigation(r).status).toBe("unknown");
    const missing=request();missing.snapshot.cells=missing.snapshot.cells.filter(c=>c.x!==2);
    missing.snapshot.edges=missing.snapshot.edges.filter(e=>e.from.x!==2&&e.to.x!==2);
    expect(selectLocalNavigation(missing).status).toBe("unknown");
    const unknown=request();unknown.snapshot.tiles[0]!.loaded=false;
    unknown.snapshot.cells=unknown.snapshot.cells.map(c=>({...c,status:"unknown",heightMm:null,supportRef:null,occupancyRef:null}));
    unknown.snapshot.edges=[];expect(selectLocalNavigation(unknown).status).toBe("unknown");
    const closed=request();closed.snapshot.edges=closed.snapshot.edges.map(e=>({...e,status:"blocked"}));
    expect(selectLocalNavigation(closed).status).toBe("blocked");
    closed.snapshot.bounds.boundary="unknown";expect(selectLocalNavigation(closed).status).toBe("unknown");
    block(closed,4,1);expect(selectLocalNavigation(closed).status).toBe("blocked");
  });
  it("ends only at an independently listed eligible target, with a stable zero-distance result",()=>{
    const r=request();r.target.eligibleCells=[{x:0,z:1},{x:4,z:1}];
    const selected=select(r);expect(selected.path).toHaveLength(1);expect(selected.targetRef).toBe("market");
    r.target.eligibleCells=[{x:4,z:0},{x:4,z:2}];expect(select(r).path.at(-1)).toMatchObject({x:4,z:0});
    r.target.eligibleCells=[];expect(selectLocalNavigation(r).status).toBe("invalid");
  });
  it("checks current exact revisions, directed collision proof and mobility/step limits",()=>{
    const cases:((r:LocalNavigationRequest)=>void)[]=[
      r=>{r.target.worldId="other"},r=>{r.target.instanceRef="other"},r=>{r.target.geometryRevision="other"},r=>{r.target.occupancyRevision="other"},
      r=>{r.snapshot.edges[0]!.geometryRevision="other"},r=>{r.snapshot.edges[0]!.occupancyRevision="other"},
      r=>{r.snapshot.edges[0]!.profileRef="other"},r=>{r.snapshot.edges[0]!.sweptRadiusMm=200},
      r=>{r.snapshot.edges[0]!.fromSupportRef="other"},r=>{r.snapshot.edges[0]!.toSupportRef="other"},
      r=>{r.snapshot.edges[0]!.proofRef=""},r=>{r.snapshot.edges[0]!.to={x:1,z:1}},
      r=>{r.snapshot.cells[0]!.heightMm=2000},r=>{r.snapshot.tiles[0]!.loaded=false},
      r=>{r.snapshot.cells.push(r.snapshot.cells[0]!)},r=>{r.snapshot.edges.push(r.snapshot.edges[0]!)},r=>{r.snapshot.tiles.push(r.snapshot.tiles[0]!)},
      r=>{r.snapshot.cells[0]!.tileId="missing"},r=>{r.snapshot.bounds.maxX=10000},r=>{r.start.x=-1},
    ];
    for(const modify of cases){const r=request();modify(r);expect(selectLocalNavigation(r).status).toBe("invalid");}
    const r=request(),prior=select(r);
    r.snapshot.occupancyRevision="occupancy-2";r.target.occupancyRevision="occupancy-2";
    for(const edge of r.snapshot.edges)edge.occupancyRevision="occupancy-2";
    expect(revalidateLocalNavigation(r,prior).status).toBe("stale");
    const direct=request();
    direct.snapshot.edges=direct.snapshot.edges.filter(e=>e.from.x===e.to.x||e.to.x>e.from.x);
    expect(select(direct).path).toHaveLength(5);direct.start={x:4,z:1};direct.target.eligibleCells=[{x:0,z:1}];
    expect(selectLocalNavigation(direct).status).toBe("unknown");
  });
  it("returns inert whole-request budget refusals, and strictly rejects malformed data",()=>{
    const r=request();r.enabled=false;expect(selectLocalNavigation(r).status).toBe("disabled");
    for(const patch of [{maxCells:2},{maxEdges:2},{maxVisited:2},{maxPathCells:2}]){
      const r=request();r.limits={...r.limits,...patch};expect(selectLocalNavigation(r).status).toBe("deferred");
    }
    for(const value of [null,{}, { ...request(), extra:true },{...request(),enabled:"yes"}, {...request(),limits:{...request().limits,maxVisited:-1}}]){
      expect(selectLocalNavigation(value).status).toBe("invalid");
    }
    expect(selectLocalNavigation({...request(),get enabled(){throw Error("must not invoke getter");}}).status).toBe("invalid");
    expect(revalidateLocalNavigation(request(),null).status).toBe("stale");
    expect(revalidateLocalNavigation(request(),{get path(){throw Error("getter");}}).status).toBe("stale");
    expect(selectLocalNavigation({...request(),extra:"x".repeat(513)}).status).toBe("deferred");
    const blockedStart=request();block(blockedStart,0,1);expect(selectLocalNavigation(blockedStart).status).toBe("blocked");
    const unknownStart=request();unknownStart.snapshot.cells=unknownStart.snapshot.cells.filter(c=>c.x!==0||c.z!==1);
    unknownStart.snapshot.edges=unknownStart.snapshot.edges.filter(e=>!(e.from.x===0&&e.from.z===1||e.to.x===0&&e.to.z===1));
    expect(selectLocalNavigation(unknownStart).status).toBe("unknown");
  });
});

describe("bounded navigation data edge cases",()=>{
  it("rejects hostile plain-data format and engineering caps before traversal",()=>{
    const r=request();
    const cycle:Record<string,unknown>={};cycle.self=cycle;
    const deep=()=>{let node:unknown={};for(let i=0;i<14;i++)node={a:node};return node;};
    const strangeArray:unknown[]=Object.setPrototypeOf([],null) as unknown[];
    const symbol=Symbol("unexpected"),symbolObject={a:1,[symbol]:2};
    // A bounded-depth shared tree is small in memory but expands beyond the
    // preflight visit cap when detached as plain JSON.
    let tree:unknown={};
    for(let i=0;i<7;i++)tree=Object.fromEntries(Array.from("abcdefghijklm",k=>[k,tree]));
    for(const value of [cycle,deep(),Object.create({}),strangeArray,symbolObject,new Array(3),undefined]){
      expect(selectLocalNavigation({...r,extra:value}).status).toBe("invalid");
    }
    for(const value of [Array(3000).fill("x".repeat(512)), tree, Array(16385).fill(null),Object.fromEntries(Array.from({length:33},(_,i)=>["p"+i,0]))]){
      expect(selectLocalNavigation({...r,extra:value}).status).toBe("deferred");
    }
    expect(selectLocalNavigation({...r,["x".repeat(513)]:0}).status).toBe("deferred");
    const nullPrototype=Object.assign(Object.create(null) as LocalNavigationRequest,request());
    expect(selectLocalNavigation(nullPrototype)).toEqual(selectLocalNavigation(request()));
  });
  it("rejects impossible physical coordinates and invalid blocked/unknown support claims; propagates unavailable current route",()=>{
    const far=request();far.snapshot.originMm.x=1_000_000_000;
    expect(selectLocalNavigation(far).status).toBe("invalid");
    const blocked=request();block(blocked,2,1);
    blocked.snapshot.cells.find(c=>c.x===2&&c.z===1)!.heightMm=380;
    expect(selectLocalNavigation(blocked).status).toBe("invalid");
    const unknown=request();block(unknown,2,1);
    unknown.snapshot.cells.find(c=>c.x===2&&c.z===1)!.status="unknown";
    expect(selectLocalNavigation(unknown).status).toBe("invalid");
    const current=request(),prior=select(current);current.enabled=false;
    expect(revalidateLocalNavigation(current,prior).status).toBe("disabled");
    current.enabled=true;current.snapshot.edges=[];
    expect(revalidateLocalNavigation(current,prior).status).toBe("unknown");
  });
});
