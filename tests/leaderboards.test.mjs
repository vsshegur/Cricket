import assert from 'node:assert/strict'
import { aggregateCareer, ranked, categories, statsFor } from '../src/lib/leaderboards.mjs'
import {newScore,applyCommand} from '../src/lib/scoring.mjs'
const matches=[{status:'complete',award:'a',career:[{id:'a',name:'A',runs:30,balls:20,outs:1,wickets:2,bowlBalls:12,bowlRuns:10,catches:1,highest:30},{id:'b',name:'B',runs:4,balls:1,wickets:1,bowlBalls:1,bowlRuns:0}]},{status:'complete',career:[{id:'a',name:'A',runs:60,balls:40,outs:2,wickets:2,bowlBalls:12,bowlRuns:8,highest:60,fifties:1},{id:'c',name:'C',runs:90,balls:60,outs:3,wickets:3,bowlBalls:30,bowlRuns:15,highest:90}]},{status:'live',career:[{id:'a',runs:999}]}]
const rows=aggregateCareer(matches),a=rows.find(p=>p.id==='a'),b=rows.find(p=>p.id==='b')
assert.equal(a.runs,90);assert.equal(a.matches,2);assert.equal(a.strikeRate,150);assert.equal(a.battingAverage,30);assert.equal(a.economy,4.5);assert.equal(a.highest,60);assert.equal(a.awards,1);assert.equal(a.allRoundPoints,178);assert.equal(b.battingAverage,null)
const metric=(cat,key)=>categories[cat].find(m=>m.key===key)
assert.deepEqual(ranked(rows,metric('batting','strikeRate')).map(p=>p.id),['a','c'])
assert.deepEqual(ranked(rows,metric('bowling','economy')).map(p=>p.id),['c','a'])
assert.deepEqual(ranked(rows,metric('batting','runs')).map(p=>p.rank),[1,1,3])
assert.throws(()=>aggregateCareer([{status:'complete',career:[{id:'a'},{id:'a'}]}]),/Duplicate/)
const teams={A:['a','b'].map(id=>({id,name:id})),B:['x','y'].map(id=>({id,name:id}))},device='device_abcdefghijk'
let s=newScore({id:'m',groupId:'g',teams,first:'A',rules:{overs:1},actor:'u',device,common:{id:'common',name:'Common'}}),n=0
const act=(kind,event)=>s=applyCommand(s,{kind,event,id:'leaderboard_test_'+String(++n).padStart(4,'0'),device,epoch:s.epoch,revision:s.revision},'u')
act('event',{kind:'open',striker:'common',non:'a',bowler:'x'});act('event',{kind:'ball',runs:4,boundary:true})
for(let i=0;i<5;i++)act('event',{kind:'ball',runs:0})
act('lock');act('event',{kind:'open',striker:'common',non:'y',bowler:'a'});act('event',{kind:'ball',runs:6,boundary:true});act('lock')
const result=statsFor(s);assert.equal(result.filter(p=>p.id==='common').length,1);assert.equal(result.find(p=>p.id==='common').runs,10);assert.equal(result.find(p=>p.id==='common').innings,2);assert.equal(result.find(p=>p.id==='x').dotBalls,5);assert.deepEqual(result.find(p=>p.id==='x').bestBowling,{wickets:0,runs:4})
console.log('Leaderboard tests: 18 assertions passed')
