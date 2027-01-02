import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const require=createRequire(import.meta.url), cjs=process.argv[2]==='cjs';
const load=specifier=>cjs?require(specifier):import(specifier);
const api=await load('@plasius/game-runtime/actors');
const knowledge=await load('@plasius/game-runtime/actors/knowledge');
const plans=await load('@plasius/game-runtime/actors/plans');
assert.deepEqual(Object.keys(api).sort(),['actorResourceOwner','createActorPorts','createPersistentActor','replayPersistentActor','restorePersistentActor','selectDailyNpcActivities','prepareDailyNpcActivity'].sort());
const authorize=(input,view)=>{
 const human=['grant','revoke','return-player'].includes(input.operation.kind);
 const source=['resume','receipt','continuity'].includes(input.operation.kind)?'world':human?'player':view.providerKind;
 const providerId=source==='world'?'world':human?'provider':view.providerId;
 return {allowed:true,actorId:input.actorId,worldId:input.worldId,requestId:input.id,policyVersion:'fixture',providerId,decisionProviderId:providerId,source,origin:source==='player'?'direct-player':source,reference:'proof-'+input.id};
};
for(const world of ['island','station']){
 const day=86400000, hour=3600000;
 const schedule={enabled:true,schedule:{id:'native',revision:1,worldId:world,anchorRef:'clock-anchor',effectiveFromWorldMs:0,slots:[]},
  clock:{worldId:world,anchorRef:'clock-anchor',revision:2,worldMs:8*hour+45*60000,worldRevision:2},
  cursor:{worldId:world,anchorRef:'clock-anchor',scheduleId:'native',revision:0,throughWorldMs:7*hour+45*60000},
  throughWorldMs:8*hour+45*60000,limits:{maxCatchUpMs:day,maxOccurrences:5,maxSlots:8,maxCommitted:8},committedIds:[]};
 const residents=new Map();
 for(const [i,[id,role,intent,targetRef]] of [['hearth-1','soldier','buy-bread','hearth-2'],['hearth-3','adventurer','buy-apple','hearth-2'],['hearth-2','merchant','speak','hearth-1']].entries()){
  const target={embodimentId:'body:'+id,contextId:world},providerId='npc:'+id;
  const npc=api.createPersistentActor({actor:{actorId:id,worldId:world,rulesVersion:'v1',continuityRef:'continuity:'+id,authority:{providerId,kind:'npc',epoch:1},embodiments:[{id:target.embodimentId,kind:'physical'}],contexts:[world],bindings:[target],initialFocus:null,queueLimit:8},policyVersion:'fixture',completionProviderId:'completion'});
  residents.set(id,npc);schedule.schedule.slots.push({id:'slot-'+i,actorId:id,providerId,roleRef:role,ruleRef:'rule:'+intent,offsetMs:8*hour+i*5*60000,action:{intent,target,targetRef,phases:['perform']}});
 }
 const selection=api.selectDailyNpcActivities(schedule);
 assert.equal(selection.status,'selected');assert.equal(selection.occurrences.length,3);
 assert.deepEqual(api.selectDailyNpcActivities(JSON.parse(JSON.stringify(schedule))),selection);
 for(const occurrence of selection.occurrences){
  const resident=residents.get(occurrence.actorId),actor=resident.view(),before=resident.snapshot();
  const evidence={occurrenceId:occurrence.id,clockRevision:2,worldRevision:2,scheduleRevision:1,roleRef:occurrence.roleRef,actor,observationRef:'native-observation',actionRef:occurrence.ruleRef,observedTargetRef:occurrence.action.targetRef,observedAtWorldMs:schedule.clock.worldMs,controlReady:true,present:true,targetVisible:true,actionAllowed:true};
  const candidate=api.prepareDailyNpcActivity(schedule,occurrence,actor,evidence);assert.equal(candidate.status,'prepared');
  assert.equal(api.prepareDailyNpcActivity(schedule,occurrence,actor,{...evidence,targetVisible:false}).status,'unqualified');
  assert.equal(api.prepareDailyNpcActivity(schedule,occurrence,actor,{...evidence,worldRevision:1}).status,'unqualified');
  assert.deepEqual(resident.snapshot(),before);
  const forged=resident.apply({type:'actorControlInput',version:'1.0.0',id:occurrence.id,actorId:actor.actorId,worldId:world,expectedRevision:actor.revision,at:schedule.clock.worldMs,lease:{authorityEpoch:actor.authorityEpoch,focusEpoch:actor.focusEpoch,taskGeneration:actor.taskGeneration,consentEpoch:actor.consentEpoch,expiresAt:schedule.clock.worldMs+1000},operation:{kind:'command',commandKind:'direct-action',...candidate.action}});
  assert.equal(forged.status,'unauthorized','A selected schedule candidate is not Control admission');
 }
 schedule.committedIds=[selection.occurrences[0].id];assert.equal(api.selectDailyNpcActivities(schedule).occurrences.length,2);
 schedule.limits.maxOccurrences=1;assert.equal(api.selectDailyNpcActivities(schedule).status,'deferred');
 assert.equal(api.selectDailyNpcActivities({...schedule,enabled:false}).status,'disabled');
 // Exact packed consumer: valid count/elapsed range whose expansion exceeds
 // the state-byte budget is deferred consistently by both entry functions.
 const oversized=structuredClone(schedule);oversized.committedIds=[];oversized.cursor.throughWorldMs=0;oversized.throughWorldMs=31*day;oversized.clock.worldMs=oversized.throughWorldMs;
 oversized.limits={maxCatchUpMs:31*day,maxOccurrences:4096,maxSlots:32,maxCommitted:8};oversized.schedule.slots=Array.from({length:32},(_,i)=>({...structuredClone(oversized.schedule.slots[0]),id:'slot-'+i}));
 assert.deepEqual(api.selectDailyNpcActivities(oversized),{status:'deferred'});assert.deepEqual(api.prepareDailyNpcActivity(oversized,null,null,null),{status:'deferred'});
 oversized.throughWorldMs=2*day;assert.equal(api.selectDailyNpcActivities(oversized).occurrences.length,64);
 // Separate exact packed permanent retirement and resumed NPC authorization.
 {
  const retiredSchedule=structuredClone(schedule);retiredSchedule.committedIds=[];retiredSchedule.limits.maxOccurrences=5;
  const o=api.selectDailyNpcActivities(retiredSchedule).occurrences[0],oldProvider='former-player',body=o.action.target;
  const formerOptions={actor:{actorId:o.actorId,worldId:world,rulesVersion:'v1',continuityRef:'former-continuity',authority:{providerId:oldProvider,kind:'player',epoch:1},embodiments:[{id:body.embodimentId,kind:'physical'}],contexts:[world],bindings:[body],initialFocus:body,queueLimit:4},policyVersion:'fixture',completionProviderId:'completion'};
  const proof={oldActorId:o.actorId,oldWorldId:world,oldPlayerProviderId:oldProvider,nextActorId:'new-traveller',nextWorldId:world,npcProviderId:o.providerId,expectedRosterRevision:1,selectionRef:'verified-selection',confirmationRef:'verified-confirmation'};
  let allowCommand=false;
  const authorized=(input,view)=>{const kind=input.operation.kind,source=kind==='retire-player'?'player':kind==='resume'?'world':'npc';if(source==='npc'&&!allowCommand)return null;const providerId=source==='player'?oldProvider:source==='world'?'world':view.providerId;return {allowed:true,actorId:input.actorId,worldId:input.worldId,requestId:input.id,policyVersion:'fixture',providerId,decisionProviderId:providerId,source,origin:source==='player'?'direct-player':source,reference:'proof-'+input.id,...(kind==='retire-player'?{retirementProof:proof}:{})};};
  let former=api.createPersistentActor(formerOptions,{authorize:authorized});const history=[];
  const input=(id,operation)=>{const v=former.view(),at=former.snapshot().at+1;return {type:'actorControlInput',version:operation.kind==='retire-player'?'1.2.0':'1.0.0',id,actorId:v.actorId,worldId:world,expectedRevision:v.revision,at,lease:{authorityEpoch:v.authorityEpoch,focusEpoch:v.focusEpoch,taskGeneration:v.taskGeneration,consentEpoch:v.consentEpoch,expiresAt:at+100},operation};};
  const apply=(id,operation)=>{const result=former.apply(input(id,operation));assert.equal(result.status,'accepted');history.push(result.record);};
  const command={kind:'command',commandKind:'direct-action',...o.action};const oldInput=input('old-human',command);
  apply('retire',{kind:'retire-player',npcProviderId:proof.npcProviderId,nextActorId:proof.nextActorId,nextWorldId:proof.nextWorldId,expectedRosterRevision:proof.expectedRosterRevision,selectionRef:proof.selectionRef,confirmationRef:proof.confirmationRef});
  former=api.restorePersistentActor(formerOptions,former.snapshot(),{authorize:authorized});apply('resume',{kind:'resume'});
  const v=former.view(),state=former.snapshot();assert.equal(v.mode,'retired-npc');assert.equal(v.providerKind,'npc');assert.equal(state.playerAssociated,false);
  const evidence={occurrenceId:o.id,clockRevision:o.clockRevision,worldRevision:o.worldRevision,scheduleRevision:o.scheduleRevision,roleRef:o.roleRef,actor:v,observationRef:'current-observation',actionRef:o.ruleRef,observedTargetRef:o.action.targetRef,observedAtWorldMs:retiredSchedule.clock.worldMs,controlReady:true,present:true,targetVisible:true,actionAllowed:true};
  assert.equal(api.prepareDailyNpcActivity(retiredSchedule,o,v,evidence).status,'prepared');assert.equal(api.prepareDailyNpcActivity(retiredSchedule,o,v,{...evidence,controlReady:false}).status,'unqualified');
  assert.deepEqual(former.snapshot(),state);assert.notEqual(former.apply(oldInput).status,'accepted');assert.equal(former.apply(input('no-authority',command)).status,'unauthorized');
  allowCommand=true;apply('independent-npc',command);assert.deepEqual(api.replayPersistentActor(formerOptions,history),former.snapshot());
 }

 const target={embodimentId:'body',contextId:world},other={embodimentId:'signal',contextId:'dream'};
 const options={actor:{actorId:'traveller',worldId:world,rulesVersion:'v1',continuityRef:'source',authority:{providerId:'provider',kind:'player',epoch:1},embodiments:[{id:'body',kind:'physical'},{id:'signal',kind:'nonphysical'}],contexts:[world,'dream'],bindings:[target,other],initialFocus:target,queueLimit:8},policyVersion:'fixture',completionProviderId:'completion'};
 let actor=api.createPersistentActor(options,{authorize}),records=[];
 assert.deepEqual(Object.keys(actor).sort(),['apply','snapshot','view']);
 const packet=(id,operation)=>{const v=actor.view(),at=actor.snapshot().at+1;return {type:'actorControlInput',version:operation.kind==='commands'?'1.1.0':'1.0.0',id,actorId:v.actorId,worldId:world,expectedRevision:v.revision,at,lease:{authorityEpoch:v.authorityEpoch,focusEpoch:v.focusEpoch,taskGeneration:v.taskGeneration,consentEpoch:v.consentEpoch,expiresAt:at+100},operation}};
 const accept=(id,operation)=>{const input=packet(id,operation),result=actor.apply(input);assert.equal(result.status,'accepted');records.push(result.record);return {input,...result}};
 const first=accept('batch',{kind:'commands',actions:['inspect','walk','inspect'].map((intent,i)=>({id:'occurrence-'+i,intent,target,phases:['perform'],targetRef:'typed-'+i}))});
 assert.deepEqual(actor.snapshot().actor.pending.map(item=>item.command.intent),['inspect','walk','inspect']);
 assert.equal(actor.apply(first.input).status,'duplicate');
 const identity={actorId:'traveller',worldId:world,continuityRef:'source',pageId:'page',journalRef:'private-journal',sourceGeneration:1};
 const memoryOptions={identity,policy:{version:'fixture',timeBasis:'world-ms',recallCap:100,weights:{witnessing:1,experiencing:2,learning:3},decayNumerator:1,decayDenominator:10,compactBelow:2,limits:{traces:4,contributions:4,beliefs:4,textChars:256,references:16,replay:16}}};
 const page=knowledge.createActorMemoryPage(memoryOptions);
 assert.deepEqual(knowledge.replayActorMemory(memoryOptions,[],page),page);
 const view=knowledge.projectActorMemory(memoryOptions,page,{actorId:identity.actorId,worldId:world,at:0,timeBasis:'world-ms',expectedRevision:0,maxTraces:4,maxBeliefs:4});
 assert(!JSON.stringify(view).includes('private-journal'));
 const root={reference:'private-root',revision:0,schemaVersion:'1.0.0',policyVersion:'fixture',sourceGeneration:1,sourceCursor:0};
 accept('knowledge',{kind:'continuity',slot:'knowledge',expected:null,next:root});
 accept('consent',{kind:'grant',grantId:'standing',providerId:'clone',scopeRefs:['known-actions'],takeover:true});
 const checkpoint=JSON.parse(JSON.stringify(actor.snapshot())),oldEpoch=actor.view().focusEpoch;
 actor=api.restorePersistentActor(options,checkpoint,{authorize});
 assert.deepEqual(actor.snapshot(),checkpoint);
 assert.equal(actor.apply(packet('no-auto-start',{kind:'reserve'})).status,'resume-required');
 accept('resume-one',{kind:'resume'});
 const second=api.restorePersistentActor(options,actor.snapshot(),{authorize});actor=second;accept('resume-two',{kind:'resume'});
 assert(actor.view().focusEpoch>oldEpoch);assert.equal(actor.view().focus,null);
 assert.equal(actor.snapshot().actor.pending.length,3);assert.deepEqual(actor.snapshot().continuity.knowledge,root);
 assert.equal(actor.apply({...first.input,id:'old-new-request',expectedRevision:actor.view().revision,at:actor.snapshot().at+1}).status,'stale-lease');
 assert.deepEqual(api.replayPersistentActor(options,records),actor.snapshot());
 assert(!JSON.stringify(actor.view()).includes('private-root'));
 const a=api.actorResourceOwner(world,'traveller',target,{id:'mana',owner:'actor'}),b=api.actorResourceOwner(world,'traveller',other,{id:'mana',owner:'actor'});assert.deepEqual(a,b);
 const ports=api.createActorPorts({timeoutMs:100,maxActive:1});ports.attach('analyst','known');const result=await ports.call('analyst',value=>value);assert.equal(result.status,'available');assert.equal(result.value,'known');
 // Parser checks below are structural, not proof of model calibration or world permission.
 const stamp={registryRevision:'r1',catalogueRevision:'r1',templateRevision:'r1',knowledgeRevision:'r1',worldRulesRevision:'r1',observationRevision:'r1',controlRevision:'r1',revocationRevision:'r1',evidenceRevision:'r1',experienceRevision:'r1',interpreterRevision:'r1'};
 const planIdentity={speakerId:'provider',controllerId:'provider',characterId:'traveller',characterExperienceId:'experience',experienceContext:{kind:'present',contextId:world,revision:'r1'}};
 const binding={type:'actorPlanBinding',version:'1.0.0',worldId:world,reference:'binding',qualificationRef:'qualification',plan:{type:'adaptiveResolvedPlan',version:'1.0.0',planId:'plan',requestId:'request',characterId:'traveller',dependencies:stamp,roots:['occurrence'],nodes:[{kind:'action',occurrenceId:'occurrence',executorCharacterId:'traveller',intent:{intentId:'inspect',revision:'1'},action:{actionId:'inspect',revision:'1'},arguments:[]}]},lease:{type:'adaptiveDecisionLease',version:'1.0.0',decisionId:'decision',requestId:'request',requestDigest:'request-digest',planId:'plan',planDigest:'plan-digest',identity:planIdentity,dependencies:stamp,authorityReceiptId:'authority',clockId:'request-clock',hostReceivedAtMs:0,issuedAtMs:1,expiresAtMs:250},control:{requestId:'transaction',expectedRevision:0,at:1,lease:{authorityEpoch:1,focusEpoch:1,taskGeneration:0,consentEpoch:0,expiresAt:100},goalSequence:null},commands:[{occurrenceId:'occurrence',commandId:'command',targetRef:'target',target,phases:['perform']}]};
 assert.deepEqual(plans.parseActorPlanBinding(binding),binding);
 const candidateActor=api.createPersistentActor(options,{authorize});
 const planContext={enabled:true,current:{nowMs:100,clockId:'request-clock',requestDigest:'request-digest',planDigest:'plan-digest',identity:planIdentity,dependencies:stamp},control:candidateActor.view(),definitions:[{type:'adaptiveCanonicalIntent',version:'1.0.0',intentId:'inspect',revision:'1',originatingCharacterId:'traveller',meaning:{effects:[{conceptId:'inspect-concept',arguments:[]}],conditions:[],prohibitions:[]},parameters:[]}],qualification:{reference:'qualification',decisionId:'decision',planDigest:'plan-digest',requestDigest:'request-digest',confidence:0.9}};
 const proposal=plans.prepareActorPlanBinding(binding,planContext);assert.equal(proposal.status,'prepared');
 const checked=plans.revalidatePreparedActorPlan(proposal.binding,proposal.input,structuredClone(binding),planContext);assert.deepEqual(checked,proposal);
 const corrupt=structuredClone(proposal.input);corrupt.operation.actions[0].targetRef='forged';
 assert.equal(plans.revalidatePreparedActorPlan(proposal.binding,corrupt,binding,planContext).reasons[0],'command-mismatch');
 assert.equal(plans.revalidatePreparedActorPlan(proposal.binding,proposal.input,binding,{...planContext,current:{...planContext.current,nowMs:250}}).status,'stale');
 assert.equal(candidateActor.snapshot().actor.pending.length,0);
 assert.equal(candidateActor.apply(checked.input).status,'accepted');
 assert.equal(candidateActor.apply(checked.input).status,'duplicate');

 const invalid=structuredClone(binding);delete invalid.plan.nodes[0].action;
 assert.throws(()=>plans.parseActorPlanBinding(invalid),/invalid-actor-plan-binding/,'Packed dependency must retain whole-object validation for action array members');
}
const installed=JSON.parse(readFileSync(join(process.cwd(),'node_modules/@plasius/game-runtime/package.json'),'utf8'));
assert.equal(installed.dependencies['@plasius/schema'],'1.5.9');
assert.equal(installed.dependencies['@plasius/ai'],undefined);
console.log(JSON.stringify({format:cjs?'cjs':'esm',worlds:2,oneControlOwner:true,knowledgeRootsRetained:true,strictArrayMemberValidation:true,nativeNpcSchedule:true,retiredNpcSchedule:true,expandedPageByteBudget:true}));
