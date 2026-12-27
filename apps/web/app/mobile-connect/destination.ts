// Only these local destinations may receive a workspace handoff. Never relay
// a client-provided URL, OAuth callback or session credential.
const targets = new Map([
 ['calendar',{label:'Connect Google Calendar',path:'/api/scheduling/auth/google',admin:true}],
 ['sheets',{label:'Connect Google Sheets',path:'/api/data/auth/google-sheets',admin:true}],
 ['whatsapp',{label:'Connect WhatsApp',path:'/whatsapp-inbox/accounts',admin:true}],
 ['instagram',{label:'Connect Instagram',path:'/instagram-inbox/accounts',admin:true}],
 ['settings',{label:'Workspace settings and branding',path:'/settings/tenant',admin:true}],
 ['models',{label:'Model networking',path:'/settings/tenant/llm-providers',admin:true}],
 ['links',{label:'Agent links',path:'/settings/tenant/agent-links',admin:true}],
 ['creator',{label:'Build with AI',path:'/agents/create-chat',admin:false}],
 ['agents',{label:'Advanced agent settings',path:'/agents',admin:false}],
 ['admin',{label:'Platform administration',path:'/admin',admin:false}]
])
export function destination(service:string){return targets.get(service)??null}
