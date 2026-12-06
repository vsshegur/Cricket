import { inningsView } from './scoring.mjs'
const sums=['runs','balls','fours','sixes','innings','outs','wickets','bowlRuns','bowlBalls','maidens','catches','runOuts','stumpings','fifties','hundreds','ducks','dotBalls','fourWickets']
const blank=p=>({id:p.id,name:p.name,...Object.fromEntries(sums.map(k=>[k,0])),highest:0,bestBowling:null})
const better=(a,b)=>!a?b:!b?a:b.wickets>a.wickets||b.wickets===a.wickets&&b.runs<a.runs?b:a
export function statsFor(s){
  const out=new Map()
  const row=p=>{if(!out.has(p.id))out.set(p.id,blank(p));return out.get(p.id)}
  for(let i=0;i<s.innings.length;i++){
    const v=inningsView(s,i)
    for(const p of v.bat){
      const z=row(p);z.runs+=p.runs;z.balls+=p.balls;z.fours+=p.fours;z.sixes+=p.sixes;z.innings+=p.appeared?1:0;z.outs+=p.out?1:0;z.highest=Math.max(z.highest,p.runs)
      if(p.runs>=100)z.hundreds++;else if(p.runs>=50)z.fifties++
      if(p.out&&p.runs===0)z.ducks++
      if(p.dismissal?.fielder){const f=v.bowl.find(b=>b.id===p.dismissal.fielder);if(f){const r=row(f);if(p.dismissal.type==='caught')r.catches++;if(p.dismissal.type==='runOut')r.runOuts++;if(p.dismissal.type==='stumped')r.stumpings++}}
    }
    for(const p of v.bowl){
      const z=row(p);z.wickets+=p.wickets;z.bowlRuns+=p.runs;z.bowlBalls+=p.balls;z.maidens+=p.maidens
      if(p.wickets>=4)z.fourWickets++
      if(p.balls||p.runs||p.wickets)z.bestBowling=better(z.bestBowling,{wickets:p.wickets,runs:p.runs})
    }
    for(const b of v.history){if(b.counts&&b.runs===0){const p=v.bowl.find(x=>x.id===b.bowler);if(p)row(p).dotBalls++}}
  }
  return [...out.values()]
}
export function aggregateCareer(matches){
  const stats=new Map()
  for(const match of matches){
    if(match.status!=='complete')continue
    const seen=new Set()
    for(const p of match.career||[]){
      if(seen.has(p.id))throw Error('Duplicate player statistics in a match');seen.add(p.id)
      if(!stats.has(p.id))stats.set(p.id,{...blank(p),matches:0,awards:0})
      const z=stats.get(p.id);z.matches++
      for(const k of sums)z[k]+=p[k]||0
      z.highest=Math.max(z.highest,p.highest||0);z.bestBowling=better(z.bestBowling,p.bestBowling)
      if(match.award===p.id)z.awards++
    }
  }
  return [...stats.values()].map(p=>({...p,
    battingAverage:p.outs?p.runs/p.outs:null,strikeRate:p.balls?100*p.runs/p.balls:null,
    economy:p.bowlBalls?6*p.bowlRuns/p.bowlBalls:null,bowlingAverage:p.wickets?p.bowlRuns/p.wickets:null,
    bowlingStrikeRate:p.wickets?p.bowlBalls/p.wickets:null,fielding:p.catches+p.runOuts+p.stumpings,
    boundaries:p.fours+p.sixes,allRoundPoints:p.runs+20*p.wickets+8*(p.catches+p.runOuts+p.stumpings)
  }))
}
const by=(key,label,unit,opts={})=>({key,label,unit,...opts})
export const categories={
 batting:[by('runs','Most runs','runs'),by('strikeRate','Highest strike rate','SR',{min:'balls',threshold:20,qualification:'Minimum 20 balls faced',decimals:2}),by('battingAverage','Best batting average','avg',{min:'outs',threshold:3,qualification:'Minimum 3 dismissals',decimals:2}),by('highest','Highest individual score','runs'),by('fours','Most fours','4s'),by('sixes','Most sixes','6s'),by('boundaries','Most boundaries','boundaries'),by('fifties','Most fifties','50s'),by('hundreds','Most centuries','100s')],
 bowling:[by('wickets','Most wickets','wkts'),by('economy','Most economical bowler','runs/6 balls',{ascending:true,min:'bowlBalls',threshold:24,qualification:'Minimum 24 legal balls; normalized to 6-ball overs',decimals:2}),by('bowlingAverage','Best bowling average','runs/wkt',{ascending:true,min:'wickets',threshold:3,qualification:'Minimum 3 wickets',decimals:2}),by('bowlingStrikeRate','Best bowling strike rate','balls/wkt',{ascending:true,min:'wickets',threshold:3,qualification:'Minimum 3 wickets',decimals:2}),by('dotBalls','Most dot balls','dots'),by('maidens','Most maidens','maidens'),by('fourWickets','Most 4+ wicket innings','innings')],
 fielding:[by('fielding','Most fielding contributions','dismissals'),by('catches','Most catches','catches'),by('runOuts','Most run-outs','run-outs'),by('stumpings','Most stumpings','stumpings')],
 overall:[by('awards','Most Player of the Match awards','awards'),by('allRoundPoints','All-round performance','points',{qualification:'1 point/run + 20/wicket + 8/credited fielding dismissal (custom group formula)'}),by('matches','Most scored matches','matches')]
}
export function ranked(rows,metric){
  const sorted=rows.filter(p=>Number.isFinite(p[metric.key])&&(metric.min?p[metric.min]>=metric.threshold:p[metric.key]>0))
    .sort((a,b)=>(metric.ascending?a[metric.key]-b[metric.key]:b[metric.key]-a[metric.key])||a.name.localeCompare(b.name)||a.id.localeCompare(b.id))
  let rank=0,prev
  return sorted.map((p,i)=>{const value=p[metric.key];if(i===0||value!==prev)rank=i+1;prev=value;return {...p,rank,value}})
}
