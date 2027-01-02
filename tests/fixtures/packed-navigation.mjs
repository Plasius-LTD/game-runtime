import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url), cjs=process.argv[2]==='cjs';
const api=cjs?require('@plasius/game-runtime'):await import('@plasius/game-runtime');
for(const worldId of ['district','station']){
 const cells=[],edges=[];
 for(let x=0;x<3;x++)for(let z=0;z<2;z++)cells.push({x,z,tileId:'tile',status:'walkable',heightMm:380,supportRef:'support-'+x+z,occupancyRef:'occupancy-'+x+z});
 for(const from of cells)for(const to of cells)if(Math.abs(from.x-to.x)+Math.abs(from.z-to.z)===1)edges.push({from:{x:from.x,z:from.z},to:{x:to.x,z:to.z},status:'clear',proofRef:'edge-'+from.x+from.z+to.x+to.z,geometryRevision:'ground-1',occupancyRevision:'occupants-1',profileRef:'resident',sweptRadiusMm:380,fromSupportRef:from.supportRef,toSupportRef:to.supportRef});
 const request={enabled:true,snapshot:{worldId,instanceRef:'anchor',geometryRevision:'ground-1',occupancyRevision:'occupants-1',profile:{id:'resident',radiusMm:380,maxStepUpMm:550,maxStepDownMm:550},
  bounds:{minX:0,maxX:2,minZ:0,maxZ:1,boundary:'closed'},originMm:{x:0,z:0},cellSizeMm:500,tiles:[{id:'tile',revision:'tile-1',loaded:true}],cells,edges},
  start:{x:0,z:0},target:{worldId,instanceRef:'anchor',geometryRevision:'ground-1',occupancyRevision:'occupants-1',reference:'market',eligibleCells:[{x:2,z:0}]},
  limits:{maxCells:8,maxEdges:16,maxVisited:8,maxPathCells:8}};
 const first=api.selectLocalNavigation(request);
 assert.equal(first.status,'prepared');assert.equal(first.path.length,3);
 assert.deepEqual(api.revalidateLocalNavigation(JSON.parse(JSON.stringify(request)),first),first);
 request.snapshot.cells[2]={...request.snapshot.cells[2],status:'blocked',heightMm:null,supportRef:null};
 request.snapshot.edges=request.snapshot.edges.filter(e=>!(e.from.x===1&&e.from.z===0||e.to.x===1&&e.to.z===0));
 const second=api.selectLocalNavigation(request);assert.equal(second.status,'prepared');assert.equal(second.path.length,5);
 assert.equal(api.revalidateLocalNavigation(request,first).status,'stale');
 request.snapshot.edges=[];assert.equal(api.selectLocalNavigation(request).status,'unknown');
}
console.log(JSON.stringify({format:cjs?'cjs':'esm',worlds:2,boundedKnownNavigation:true,blockedReroute:true,missingCollisionFailsClosed:true}));
