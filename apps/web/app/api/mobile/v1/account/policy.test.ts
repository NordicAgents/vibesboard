import {it,expect} from 'vitest'
import {deletionPlan} from './policy'
const owned={id:'p',personal:true,createdBy:'me',members:1,otherAdmins:0,role:'TENANT_ADMIN'}
it('deletes only exclusively owned personal workspaces',()=>{
  expect(deletionPlan('me',[owned,{...owned,id:'team',personal:false,otherAdmins:1}])).toEqual({personalIds:['p']})
  expect(deletionPlan('me',[{...owned,personal:false,role:'MEMBER'}])).toEqual({personalIds:[]})
})
it('refuses to orphan team members or remove a shared personal workspace',()=>{
  for(const row of [{...owned,personal:false},{...owned,members:2},{...owned,createdBy:'else'}])expect(deletionPlan('me',[row])).toHaveProperty('error')
})
