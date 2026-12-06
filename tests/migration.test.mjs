import assert from 'node:assert/strict'
import { migrationPlan } from '../scripts/migration-plan.mjs'
const base={users:[{id:'u1',email:'OWNER@example.invalid',name:'Owner',pw_hash:'NEVER_COPY',salt:'NEVER_COPY'}],groups:[{id:'g1',name:'Weekly',owner_id:'u1',created_at:1}],members:[{group_id:'g1',user_id:'u1',role:'owner',joined_at:1}],players:[{id:'p1',group_id:'g1',full_name:'Player',photo_key:'g1/photo.jpg',is_active:1,is_guest:0}],matches:[{id:'m1',group_id:'g1',match_date:1,created_by:'u1'}],match_players:[{match_id:'m1',player_id:'p1',team:'A',is_captain:1,is_substitute:0}],tosses:[{id:'t1',group_id:'g1',match_id:'m1'}],photos:[{key:'g1/photo.jpg',group_id:'g1',data:'/9j/'}]}
const p=migrationPlan(base),find=path=>p.documents.find(x=>x.path===path)?.data
assert.equal(p.accounts[0].uid,'u1')
assert.equal(p.accounts[0].email,'owner@example.invalid')
assert.ok(!JSON.stringify(p).includes('NEVER_COPY'))
assert.equal(find('groups/g1/players/p1').photo_key,'photo')
assert.equal(find('groups/g1/photos/photo').data,'/9j/')
assert.equal(find('matches/m1').status,'legacy')
assert.equal(find('matches/m1').match_players[0].player_id,'p1')
assert.equal(find('groups/g1/members/u1').role,'owner')
assert.equal(find('groups/g1/members/u1').player_id,null)
assert.deepEqual(migrationPlan(base),p)
assert.throws(()=>migrationPlan({...base,photos:[]}),/Missing or cross-group photo/)
assert.throws(()=>migrationPlan({...base,members:[]}),/Missing legacy owner/)
assert.throws(()=>migrationPlan({...base,match_players:[...base.match_players,...base.match_players]}),/Invalid legacy match roster/)
console.log('Migration fixture: 13 assertions passed')
