"""Generate disabled Consumption workflow resource templates. Run only to regenerate JSON."""
import json
from pathlib import Path
schema="https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#"
secure={"secureData":{"properties":["inputs","outputs"]}}
connection={"connection":{"name":"@parameters('$connections')['office365']['connectionId']"}}
headers={"Content-Type":"application/json","X-Helpdesk-Mail-Key":"@parameters('mailKey')","X-Helpdesk-Mailbox":"@parameters('mailbox')"}
params={"$connections":{"type":"Object","defaultValue":{}},"mailKey":{"type":"SecureString"},"mailbox":{"type":"String"},"baseUrl":{"type":"String"}}
def http(endpoint,body,after=None,retry=True):
 return {"type":"Http","runAfter":after or {},"runtimeConfiguration":secure,"inputs":{"uri":"@concat(parameters('baseUrl'), '/api/mail/"+endpoint+"')","method":"POST","headers":headers,"body":body,"retryPolicy":({"type":"exponential","count":4,"interval":"PT10S","minimumInterval":"PT5S","maximumInterval":"PT1M"} if retry else {"type":"none"})}}
inbound={"$schema":schema,"contentVersion":"1.0.0.0","parameters":params,"triggers":{"New_shared_mailbox_email":{"type":"ApiConnection","recurrence":{"frequency":"Minute","interval":1},"splitOn":"@triggerBody()?['value']","runtimeConfiguration":{"secureData":{"properties":["outputs"]}},"inputs":{"host":connection,"method":"get","path":"/v2/SharedMailbox/Mail/OnNewEmail","queries":{"folderId":"Inbox","mailboxAddress":"@parameters('mailbox')","importance":"Any","hasAttachments":False,"includeAttachments":True}}}},"actions":{"Ingest_email":http("ingest","@triggerBody()")},"outputs":{}}
job="body('Claim_email')?['job']"
ref=lambda name:"@"+job+"?['"+name+"']"
send={"type":"ApiConnection","runAfter":{},"runtimeConfiguration":secure,"inputs":{"host":connection,"method":"post","path":"/v2/SharedMailbox/Mail","body":{"MailboxAddress":"@parameters('mailbox')","To":ref("to"),"Subject":ref("subject"),"Body":ref("bodyHtml"),"Importance":"Normal"},"retryPolicy":{"type":"none"}}}
complete_body={"ticketId":ref("ticketId"),"eventId":ref("eventId"),"lease":ref("lease"),"outcome":"@if(equals(actions('Send_email').status,'Succeeded'),'Sent','Unconfirmed')"}
outbound={"$schema":schema,"contentVersion":"1.0.0.0","parameters":params,"triggers":{"Every_minute":{"type":"Recurrence","recurrence":{"frequency":"Minute","interval":1},"runtimeConfiguration":{"concurrency":{"runs":1}}}},"actions":{"Claim_email":http("claim",{},retry=False),"If_email_queued":{"type":"If","runAfter":{"Claim_email":["Succeeded"]},"expression":"@not(empty("+job+"))","actions":{"Send_email":send,"Complete_email":http("complete",complete_body,{"Send_email":["Succeeded","Failed","TimedOut","Skipped"]})},"else":{"actions":{}}}},"outputs":{}}
resource_params={"location":{"type":"string","defaultValue":"[resourceGroup().location]"},"inboundName":{"type":"string","defaultValue":"helpdesk-mail-in-staging"},"outboundName":{"type":"string","defaultValue":"helpdesk-mail-out-staging"},"officeConnectionId":{"type":"string"},"officeManagedApiId":{"type":"string"},"mailbox":{"type":"string","defaultValue":"test-helpdesk@example.org"},"baseUrl":{"type":"string","metadata":{"description":"HTTPS Static Web App origin, no trailing slash"}},"mailKey":{"type":"secureString"}}
values={"$connections":{"value":{"office365":{"connectionId":"[parameters('officeConnectionId')]","connectionName":"[last(split(parameters('officeConnectionId'), '/'))]","id":"[parameters('officeManagedApiId')]"}}},"mailKey":{"value":"[parameters('mailKey')]"},"mailbox":{"value":"[parameters('mailbox')]"},"baseUrl":{"value":"[parameters('baseUrl')]"}}
def resource(name,definition):
 return {"type":"Microsoft.Logic/workflows","apiVersion":"2019-05-01","name":"[parameters('"+name+"')]","location":"[parameters('location')]","properties":{"state":"Disabled","definition":definition,"parameters":values}}
template={"$schema":"https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#","contentVersion":"1.0.0.0","parameters":resource_params,"resources":[resource("inboundName",inbound),resource("outboundName",outbound)],"outputs":{}}
p=Path(__file__).parent
for filename,val in [('mail-workflows.arm.json',template),('inbound.workflow.json',inbound),('outbound.workflow.json',outbound)]:
 (p/filename).write_text(json.dumps(val,indent=2)+'\n')
