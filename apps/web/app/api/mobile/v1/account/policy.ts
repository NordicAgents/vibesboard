interface Membership {
 id:string
 personal:boolean
 createdBy:string|null
 members:number
 otherAdmins:number
 role:string
}

export function deletionPlan(userId:string,workspaces:Membership[]):{personalIds:string[]}|{error:string}{
  const personalIds:string[]=[]
  for(const workspace of workspaces){
    if(workspace.personal){
      if(workspace.createdBy!==userId||workspace.members!==1)return {error:'Contact the workspace administrator to resolve shared ownership of a personal workspace.'}
      personalIds.push(workspace.id)
    }else if(workspace.role!=='MEMBER'&&!workspace.otherAdmins){
      return {error:'Assign another administrator in each team workspace before deleting your account.'}
    }
  }
  return {personalIds}
}
