const W=require('./front.js'); const assert=require('assert');
const T0=Date.parse('2026-12-01T00:00:00Z'), H=3600000, at=(h)=>new Date(T0+h*H).toISOString();
const N=W.GRAPH.nodes, ADJ=W.GRAPH.adj;
// edge node in front a's region (north)
const e=N.findIndex(n=>n.k===6 && W.angDiff(n.deg,0)<20); const en=N[e].name;
let moves=[["start",at(0),{}],["place",at(0.5),{node:en,front:"a",n:40}]];
let s=W.replay(moves,T0+10*H+1); // 10 hours * 40*0.25 = 100 HP -> lost at hour 10
console.log('edge',en,'own',s.own[e],s.of[e],'hp',s.hp[e],'feed0',s.feed[0].text);
assert.equal(s.of[e],'a');
// players: earn and send at it to take it back: need 40 troops push + 40 hits
moves.push(["earn",at(11),{kind:"order"}],["earn",at(11),{kind:"chat",count:30}],["send",at(11.5),{node:en,n:100}]);
s=W.replay(moves,T0+12*H); console.log('pool',s.troops,'own',s.own[e],'|',s.feed.slice(0,3).map(f=>f.text).join(' / '));
assert.equal(s.own[e],'u'); assert.equal(s.troops,25+90-80);
// bought troops land in the pool and say so in the feed
{ const b=W.replay([["start",at(0)],["earn",at(1),{kind:"buy",n:100,by:"123"}],["earn",at(1),{kind:"buy",n:0}]],T0+2*H); assert.equal(b.troops,100); assert.equal(b.feed[0].text,'+100 troops to the player pool (bought).'); assert.equal(b.rejected.length,1); assert.equal(W.view(b).nodes[0].name,W.GRAPH.nodes[0].name); console.log('buy', b.feed[0].text, '| view name', W.view(b).nodes[0].name); }
// rejected: send at unreachable inner node
moves.push(["send",at(12),{node:"A-01",n:5}],["place",at(12),{node:"A-01",front:"a",n:5}],["bogus",at(12)],["send",at(12),{node:"Z-99",n:1}]);
s=W.replay(moves,T0+13*H); console.log('rejected',s.rejected.map(r=>r.move+': '+r.why));
assert.equal(s.rejected.length,4);
// regen only while troops sit: enemy node at 50 with garrison heals 1/h
moves.push(["own",at(13),{node:en,front:"a"}],["hp",at(13),{node:en,hp:50}]);
s=W.replay(moves,T0+18*H); console.log('no garrison hp',s.hp[e]); assert.equal(s.hp[e],50);
moves.push(["troops",at(18),{node:en,n:10}]); s=W.replay(moves,T0+23*H); console.log('garrison hp',s.hp[e],'bank',W.spare(s,'a'),s.total.a); assert.equal(s.hp[e],55);
// pause stops the clock
moves.push(["pause",at(23)]); s=W.replay(moves,T0+40*H); assert.equal(s.hp[e],55); moves.push(["resume",at(40)]);
// fronts: add, off, remove
moves.push(["front",at(41),{id:"b",name:"Iron Tide",color:"#ff4d4d",dir:180}],["front",at(41),{id:"a",on:false}]);
s=W.replay(moves,T0+42*H); console.log('fronts',s.fronts.map(f=>f.id+':'+f.on).join(' '),'a held',s.own.filter((o,i)=>s.of[i]==='a').length,'|',s.feed[0].text);
moves.push(["unfront",at(42),{id:"a"}]); s=W.replay(moves,T0+43*H); assert.deepEqual(s.fronts.map(f=>f.id),['b']);
// orders: hold a node, enemy takes it -> failed
const p=N.findIndex(n=>n.k===6 && W.angDiff(n.deg,180)<20);
moves.push(["order",at(43),{node:N[p].name}],["place",at(43),{node:N[p].name,front:"b",n:100}]);
s=W.replay(moves,T0+48*H); console.log('order',s.orders, s.feed.slice(0,3).map(f=>f.text));
// order of same-time moves keeps log order; moves after now ignored
s=W.replay([["start",at(0)],["earn",at(1),{kind:"checkin"}],["earn",at(5),{kind:"checkin"}]],T0+2*H); assert.equal(s.troops,15);
// view is JSON-able and small
const v=JSON.stringify(W.view(s)); console.log('view bytes',v.length);
console.log('ALL OK');
// view says where players can send and how many it takes
{ const g=W.GRAPH, e=g.nodes.findIndex((n)=>n.name==="G-01"), nb=g.adj[e].find((j)=>j!==g.hq);
  const r=W.replay([["start",at(0)],["own",at(0),{node:"G-01",front:"a"}],["hp",at(0),{node:"G-01",hp:50}],["troops",at(0),{node:"G-01",n:4}]],T0+30*60e3), vw=W.view(r);
  assert.equal(vw.nodes[e].send,true); assert.equal(vw.nodes[e].need,4+20); assert.equal(vw.nodes[g.hq].send,false); assert.equal(vw.nodes[nb].need,0);
  console.log('send/need', vw.nodes[e], vw.nodes.filter((n)=>n.send).length); }
console.log('ALL OK (send)');
// front v front: an attack plays out over hours, rolled the same on every replay
{ const g=W.GRAPH, a=g.nodes.findIndex((n)=>n.name==="G-01"), b=g.adj[a].find((j)=>g.nodes[j].k===6) ?? g.adj[a].find((j)=>j!==g.hq);
  const B=g.nodes[b].name, fr=[{id:"a",name:"Reds"},{id:"b",name:"Blues"}];
  const base=[["start",at(0),{fronts:fr}],["own",at(0),{node:"G-01",front:"a"}],["own",at(0),{node:B,front:"b"}]];
  const go=(extra,h)=>W.replay([...base,...extra],T0+h*H+60e3);
  assert.deepEqual(W.attackersFor(go([],0),b),["a"]);
  // weak attack into a held node: fails, but the defender takes damage
  let s=go([["troops",at(0),{node:B,n:40}],["place",at(0),{node:B,front:"a",n:10}]],0);
  assert.equal(s.atk[b],10); assert.equal(W.spare(s,"a"),Math.round(700*1)-10);
  s=go([["troops",at(0),{node:B,n:40}],["place",at(0),{node:B,front:"a",n:10}]],30);
  assert.equal(s.atk[b],0); assert.equal(s.own[b],"f"); assert.equal(s.of[b],"b");
  const fail=s.feed.find((f)=>f.kind==="clash"&&/failed/.test(f.text)); assert.ok(fail); assert.match(fail.text,/lost \d+ troops? there and it.s down to \d+ HP from 100/); console.log('fail:',fail.text);
  // strong attack into an empty node: takes it
  s=go([["place",at(0),{node:B,front:"a",n:120}]],30);
  const win=s.feed.find((f)=>/took/.test(f.text)); assert.ok(win); assert.equal(s.of[b],"a"); assert.equal(s.tf[b],"a"); assert.equal(s.atk[b],0); console.log('win:',win.text);
  // same every replay; pull calls it off
  assert.deepEqual(go([["place",at(0),{node:B,front:"a",n:120}]],30).feed,s.feed);
  s=go([["place",at(0),{node:B,front:"a",n:20}],["pull",at(0),{node:B,front:"a",n:20}]],3); assert.equal(s.atk[b],0); assert.equal(W.spare(s,"a"),700);
  // the owner can't attack itself, and only one attacker at a time
  assert.equal(W.attackersFor(go([["place",at(0),{node:B,front:"a",n:5}]],0),b).join(),"a");
}
console.log('ALL OK (battle)');
// a shielded front's nodes can't be attacked by players; their own nodes can still be cleared
{ const fr=[{id:"a",name:"Reds"},{id:"b",name:"Blues"}], g=W.GRAPH, e=g.nodes.findIndex((n)=>n.name==="G-01"), ours=g.adj[e].find((j)=>j!==g.hq);
  const base=[["start",at(0),{fronts:fr}],["pool",at(0),{n:100}],["own",at(0),{node:"G-01",front:"b"}],["troops",at(0),{node:g.nodes[ours].name,front:"b",n:5}],["front",at(0),{id:"b",shield:true}]];
  let s=W.replay([...base,["send",at(0),{node:"G-01",n:10}]],T0+60e3);
  assert.equal(s.troops,100); assert.match(s.rejected[0].why,/can't be attacked/); assert.equal(W.view(s).nodes[e].send,false); assert.match(s.feed[0].text+s.feed[1].text,/can't be attacked by players now/);
  s=W.replay([...base,["send",at(0),{node:g.nodes[ours].name,n:5}]],T0+60e3); assert.equal(s.them[ours],0); assert.equal(s.troops,95);
  s=W.replay([...base,["front",at(0),{id:"b",shield:false}],["send",at(0),{node:"G-01",n:10}]],T0+60e3); assert.equal(s.troops,90);
}
console.log('ALL OK (shield)');
// personalities: attack speeds up the drain, tough cuts player hits, heal changes healing
{ const fr=(t)=>[{id:"a",name:"A",dir:0,span:90,...t}];
  const drain=(t)=>W.replay([["start",at(0),{fronts:fr(t)}],["place",at(0),{node:en,front:"a",n:40}]],T0+2*H+1).hp[e];
  assert.equal(drain({}),80); assert.equal(drain({attack:2}),60); assert.equal(drain({attack:0.5}),90);
  const hit=(t)=>{const s=W.replay([["start",at(0),{fronts:fr(t)}],["pool",at(0),{n:100}],["own",at(0),{node:en,front:"a"}],["send",at(0.5),{node:en,n:10}]],T0+H/2+1);return s.hp[e];};
  assert.equal(hit({}),75); assert.equal(hit({tough:2}),87.5);
  const heal=(t)=>W.replay([["start",at(0),{fronts:fr(t)}],["own",at(0),{node:en,front:"a"}],["hp",at(0),{node:en,hp:50}],["troops",at(0),{node:en,n:5}]],T0+4*H+1).hp[e];
  assert.equal(heal({}),54); assert.equal(heal({heal:0}),50); assert.equal(heal({heal:2.5}),60);
  const v=W.view(W.replay([["start",at(0),{fronts:fr({tough:2})}],["own",at(0),{node:en,front:"a"}]],T0+1)); assert.equal(v.nodes[e].need,80);
}
// scheduled moves happen at their time, can be cancelled, and are refused for the past
{ const base=[["start",at(0),{}]], L=(h,id,mv)=>["later",at(1),{id,at:at(h),moves:mv}];
  let s=W.replay([...base,L(5,"x",[["place",{node:en,front:"a",n:30}],["say",{text:"Here they come"}]])],T0+4*H); assert.equal(s.them[e],0); assert.equal(s.queue.length,1);
  s=W.replay([...base,L(5,"x",[["place",{node:en,front:"a",n:30}],["say",{text:"Here they come"}]])],T0+6*H); assert.equal(s.them[e],30); assert.equal(s.queue.length,0); assert.equal(s.feed.find((f)=>f.kind==="admin").text,"Here they come");
  assert.equal(s.hp[e],100-30*0.25, "drained one hour after it landed at 5:00");
  s=W.replay([...base,L(5,"x",[["place",{node:en,front:"a",n:30}]]),["cancel",at(2),{id:"x"}]],T0+6*H); assert.equal(s.them[e],0);
  s=W.replay([...base,["later",at(3),{id:"y",at:at(2),moves:[["say",{text:"x"}]]}]],T0+6*H); assert.match(s.rejected[0].why,/between now/);
  s=W.replay([...base,["later",at(1),{id:"z",at:at(2),moves:[["send",{node:en,n:5}]]}]],T0+6*H); assert.match(s.rejected[0].why,/Nothing that can be scheduled/);
}
// auto-pilot: every N hours it puts part of its bank onto its targets, the same on every replay
{ const auto={on:true,every:2,commit:20,waves:2,target:"weak"}, mv=[["start",at(0),{fronts:[{id:"a",name:"A",dir:0,span:90,auto}]}]];
  let s=W.replay(mv,T0+H+1); assert.equal(s.them.reduce((x,y)=>x+y,0),0);
  s=W.replay(mv,T0+2*H+1); const placed=s.them.filter((x)=>x>0); assert.deepEqual(placed,[70,70]); assert.equal(W.spare(s,"a"),560);
  const s2=W.replay(mv,T0+2*H+1); assert.deepEqual(s2.them,s.them);
  s=W.replay(mv,T0+4*H+1); assert.equal(W.spare(s,"a"),560-112);
  console.log('auto', s.feed.slice(0,3).map((f)=>f.text).join(' / '));
  const off=W.replay([["start",at(0),{fronts:[{id:"a",name:"A",dir:0,span:90,auto:{...auto,on:false}}]}]],T0+4*H+1); assert.equal(W.spare(off,"a"),700);
}
// a snapshot carries on exactly like a full replay
{ const auto={on:true,every:1,commit:15,waves:3,target:"random",fronts:true};
  const mv=[["start",at(0),{fronts:[{id:"a",name:"A",dir:0,span:120,auto},{id:"b",name:"B",dir:180,span:120,auto:{...auto,target:"core"}}]}],
    ["earn",at(1),{kind:"buy",n:500}],["send",at(7.2),{node:en,n:40}],["later",at(3),{id:"q",at:at(20),moves:[["say",{text:"late"}]]}],["send",at(30.5),{node:en,n:40}]];
  const snap=JSON.parse(JSON.stringify(W.snapshot(mv,T0+12.5*H)));
  for (const h of [12.5,13,20.5,40]) assert.deepEqual(JSON.parse(JSON.stringify(W.resume(snap,mv,T0+h*H))),JSON.parse(JSON.stringify(W.replay(mv,T0+h*H))),'at '+h);
  assert.deepEqual(W.resume({...snap,rules:-1},mv,T0+40*H).feed,W.replay(mv,T0+40*H).feed);
}
console.log('ALL OK (traits, later, auto, snapshot)');
{ // view gives eta: hours until a player node falls, null when nothing is on it
  const g=N.findIndex(n=>n.k===6 && W.angDiff(n.deg,0)<20);
  const r=W.replay([["start",at(0)],["front",at(0),{id:"a",name:"A",color:"#ff0000",dir:0,span:40}],["troops",at(0),{node:N[g].name,front:"a",n:10}]],T0+30*60e3), v=W.view(r);
  const x=v.nodes[g]; assert.ok(x.them>0 && x.eta>0, JSON.stringify(x)); assert.equal(x.eta, Math.ceil(x.hp/(x.them*W.DRAIN)));
  assert.ok(v.nodes.filter((n,i)=>i!==g && !n.them).every(n=>n.eta===null));
  console.log("ALL OK (eta)", x.name, x.eta+"h");
}
// friendly fronts: an ally with its own ground that players can reinforce, and that can change sides
{
  const g=W.GRAPH, x=g.nodes.findIndex((n)=>n.k===3), y=g.adj[x].find((j)=>j!==g.hq), X=g.nodes[x].name, Y=g.nodes[y].name;
  const z=g.adj[y].find((j)=>j!==x && j!==g.hq && !g.adj[x].includes(j)), Z=g.nodes[z].name; // a player node next to the ally only
  const fronts=[{id:"a",name:"Iron Tide"},{id:"b",name:"Blue Pact",side:"friend",dir:180}];
  const base=[["start",at(0),{fronts}],["own",at(0),{node:X,front:"a"}],["own",at(0),{node:Y,front:"b"}],
    ...g.adj[x].filter((j)=>j!==y && j!==g.hq).map((j)=>["own",at(0),{node:g.nodes[j].name,front:"a"}]),["earn",at(0),{kind:"chat",count:100}]];
  let s=W.replay(base,T0+H/2);
  assert.equal(W.friend(s,"b"),true); assert.equal(W.allied(s,y),true);
  assert.equal(W.canSend(s,x),true,"an enemy node next to an ally's can be attacked");
  assert.equal(W.canSend(s,y),false,"an ally's node at full health with no attack: nothing to do");
  // allies never move onto players' nodes, and players can't attack them
  s=W.replay([...base,["place",at(1),{node:Z,front:"b",n:5}],["send",at(1),{node:Y,n:5}]],T0+2*H);
  assert.deepEqual(s.rejected.map((r)=>r.move),["send","place"]); assert.equal(s.them[z],0);
  // an enemy attacks the ally; players knock attackers back and repair it
  s=W.replay([...base,["troops",at(1),{node:Y,n:30}],["place",at(1),{node:Y,front:"a",n:60}]],T0+3*H);
  assert.ok(s.atk[y]>0 && s.hp[y]<100); assert.equal(W.canSend(s,y),true);
  const atk=s.atk[y], hp=s.hp[y], pool=s.troops;
  s=W.replay([...base,["troops",at(1),{node:Y,n:30}],["place",at(1),{node:Y,front:"a",n:60}],["send",at(3),{node:Y,n:atk+4}]],T0+3*H);
  assert.equal(s.atk[y],0); assert.equal(s.af[y],null,"the attack is broken");
  assert.equal(s.hp[y],Math.min(100,hp+4*W.HIT)); assert.equal(s.own[y],"f"); assert.equal(s.of[y],"b","still the ally's");
  assert.equal(s.troops,pool-atk-4); assert.match(s.feed[0].text,/^Players sent \d+ troops to help Blue Pact hold /);
  // the ally takes an enemy node in a major order to take: done
  s=W.replay([...base,["order",at(1),{node:X}],["place",at(1),{node:X,front:"b",n:300}]],T0+40*H);
  assert.equal(s.of[x],"b"); assert.equal(s.orders[0].state,"done");
  // the ally's own node in a major order is one to hold; it falls: failed
  s=W.replay([...base,["order",at(1),{node:Y}],["place",at(1),{node:Y,front:"a",n:400}]],T0+40*H);
  assert.equal(s.orders[0].kind,"hold"); assert.equal(s.of[y],"a"); assert.equal(s.orders[0].state,"failed");
  // allies don't attack each other
  s=W.replay([...base,["front",at(1),{id:"a",side:"friend"}],["place",at(2),{node:Y,front:"a",n:5}]],T0+3*H);
  assert.equal(s.rejected[0].move,"place"); assert.equal(s.atk[y],0);
  // switching sides: turning on the players drops the hold order and it can attack them; turning back pulls it off their nodes
  s=W.replay([...base,["order",at(1),{node:Y}],["front",at(2),{id:"b",side:"enemy"}],["place",at(3),{node:Z,front:"b",n:20}]],T0+4*H);
  assert.equal(s.orders.length,0); assert.equal(s.tf[z],"b"); assert.equal(W.canSend(s,x),false,"no longer our lines");
  assert.ok(s.feed.some((f)=>f.text==="Blue Pact turned on the players."));
  s=W.replay([...base,["front",at(2),{id:"b",side:"enemy"}],["place",at(3),{node:Z,front:"b",n:20}],["front",at(4),{id:"b",side:"friend"}]],T0+8*H);
  assert.equal(s.them[z],0); assert.equal(s.hp[z],100-20*W.DRAIN,"draining stopped when it turned"); assert.equal(W.spare(s,"b"),s.total.b-W.view(s).nodes.filter((n)=>n.tf==="b").reduce((a,n)=>a+n.them,0));
  assert.equal(s.feed.find((f)=>/side now/.test(f.text)).text,"Blue Pact is fighting on the players' side now.");
  // on auto-pilot an ally only goes after enemy fronts
  s=W.replay([...base,["front",at(1),{id:"b",auto:{on:true,every:1,commit:50,waves:3,target:"weak"}}]],T0+6*H);
  assert.equal(s.tf.filter((f,i)=>f==="b" && s.own[i]==="u").length,0); assert.ok(s.af[x]==="b" || s.of[x]==="b","it attacked the enemy");
  // the view: an ally's node needs its attackers knocked back plus the repairs
  s=W.replay([...base,["troops",at(1),{node:Y,n:30}],["place",at(1),{node:Y,front:"a",n:60}]],T0+3*H);
  const vy=W.view(s).nodes[y]; assert.equal(vy.need,s.atk[y]+Math.ceil((100-s.hp[y])/W.HIT)); assert.equal(vy.send,true);
  console.log("ALL OK (friendly)", X, Y, Z);
}
// neutral fronts: fight nobody, and anyone can take their ground
{
  const g=W.GRAPH, x=g.nodes.findIndex((n)=>n.k===3), y=g.adj[x].find((j)=>j!==g.hq), X=g.nodes[x].name, Y=g.nodes[y].name;
  const z=g.adj[y].find((j)=>j!==x && j!==g.hq && !g.adj[x].includes(j)), Z=g.nodes[z].name;
  const fronts=[{id:"a",name:"Iron Tide"},{id:"n",name:"Grey Port",side:"neutral",auto:{on:true,every:1,commit:60,waves:6,target:"weak",fronts:true}}];
  const base=[["start",at(0),{fronts}],["own",at(0),{node:X,front:"a"}],["own",at(0),{node:Y,front:"n"}],["troops",at(0),{node:Y,n:20}],["earn",at(0),{kind:"chat",count:100}]];
  let s=W.replay(base,T0+6*H);
  assert.equal(W.sideOf(s,"n"),"neutral"); assert.equal(W.sideOf(s,"a"),"enemy");
  assert.equal(s.tf.filter((f,i)=>f==="n" && i!==y).length+s.af.filter((f)=>f==="n").length,0,"auto-pilot does nothing");
  // it can't move onto players' nodes or attack another front's
  s=W.replay([...base,["place",at(1),{node:Z,front:"n",n:5}],["place",at(1),{node:X,front:"n",n:5}]],T0+2*H);
  assert.deepEqual(s.rejected.map((r)=>r.move),["place","place"]);
  // players can take it, if it touches our lines
  assert.equal(W.canSend(s,y),true);
  s=W.replay([...base,["send",at(1),{node:Y,n:20+Math.ceil(100/W.HIT)}]],T0+2*H);
  assert.equal(s.own[y],"u","players took it");
  // enemy fronts can attack and take it
  s=W.replay([...base,["place",at(1),{node:Y,front:"a",n:300}]],T0+40*H);
  assert.equal(s.of[y],"a");
  // its ground isn't our lines: an enemy node walled in by it and enemy ground can't be reached
  const wall=[["start",at(0),{fronts}],["own",at(0),{node:X,front:"a"}],...g.adj[x].filter((j)=>j!==g.hq).map((j)=>["own",at(0),{node:g.nodes[j].name,front:j===y?"n":"a"}])];
  assert.equal(W.canSend(W.replay(wall,T0+H),x),false);
  // switching: an enemy going neutral calls off its attacks and comes off players' nodes
  s=W.replay([...base,["front",at(1),{id:"n",side:"enemy"}],["place",at(2),{node:Z,front:"n",n:10}],["place",at(2),{node:X,front:"n",n:10}],["front",at(3),{id:"n",side:"neutral"}]],T0+4*H);
  assert.equal(s.them[z],0); assert.equal(s.atk[x],0);
  assert.deepEqual(s.feed.filter((f)=>/neutral|against the players/.test(f.text)).map((f)=>f.text),["Grey Port stepped out of the fighting. It's neutral now.","Grey Port joined the fight against the players."]);
  // a new front can start out neutral, and a bad side is read as enemy
  s=W.replay([...base,["front",at(1),{id:"c",name:"Drifters",side:"neutral"}],["front",at(1),{id:"d",side:"pirate"}]],T0+2*H);
  assert.equal(s.feed.find((f)=>/Drifters/.test(f.text)).text,"Drifters appeared, neutral."); assert.equal(W.sideOf(s,"d"),"enemy");
  console.log("ALL OK (neutral)", X, Y, Z);
}
