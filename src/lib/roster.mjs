// Pure roster changes. The S slot can be a substitute or common player.
const slots=['A','B','S']
function locate(roster,id){return slots.find(k=>roster[k].includes(id))}
function validate(roster){
 const all=slots.flatMap(k=>roster[k])
 if(new Set(all).size!==all.length||roster.A.length<2||roster.B.length<2||roster.S.length>1)throw Error('Invalid team roster')
}
function updatedCaptains(roster,captains){return {A:roster.A.includes(captains.A)?captains.A:undefined,B:roster.B.includes(captains.B)?captains.B:undefined}}
const copy=roster=>Object.fromEntries(slots.map(k=>[k,[...roster[k]]]))
export function exchangePlayers(roster,captains,first,second){
 validate(roster)
 const a=locate(roster,first),b=locate(roster,second)
 if(!a||!b||a===b)throw Error('Choose players from different teams or slots')
 const n=copy(roster)
 n[a][n[a].indexOf(first)]=second;n[b][n[b].indexOf(second)]=first
 validate(n)
 return {roster:n,captains:updatedCaptains(n,captains)}
}
export function movePlayer(roster,captains,id,common=false){
 validate(roster)
 const a=locate(roster,id)
 if(common||!a||a==='S'||roster[a].length<=2)throw Error('Cannot move this player without unbalancing the teams or leaving too few players')
 const b=a==='A'?'B':'A',n=copy(roster)
 n[a]=n[a].filter(x=>x!==id);n[b].push(id);validate(n)
 return {roster:n,captains:updatedCaptains(n,captains)}
}
