"""Consolidate Stitch layouts into static, corrected review pages. Raw exports stay intact."""
from pathlib import Path
from html.parser import HTMLParser
import re,json
ROOT=Path(__file__).resolve().parent
OUT=ROOT/"reviewed";OUT.mkdir(exist_ok=True)
RULES={
"WK-01":[
(r"3 of 3 required done","Profile basics completed"),
(r"Contact email","Display name and skills"),
(r"Fill these key fields to start browsing and applying to local gigs\.","Add your display name, city, introduction, categories and relevant skills."),
(r"Your personal details are hidden until you confirm a gig\.[\s\S]*?before booking\.","Signed-in members can see your published profile before hiring. Contact details and private arrival information are not part of the public profile."),
(r"verified city","chosen city")],
"WK-02":[(r"Uploaded media undergoes basic automated checks for platform guidelines before public display\.","Reported samples may be reviewed by support. Moderation processes remain to be defined.")],
"WK-03":[
(r"Verified trust framework","Qualifications and evidence"),
(r"An independent verification requires written worker agreement and direct registrar check\.","The independent-check process and permitted outcomes are still to be agreed."),
(r"Request independent check\s*>?","Independent checking: proposed"),
(r"Learn how independent verification works\s*>?","Checking process pending review")],
"WK-04":[
(r"Used strictly to filter matching gig postings and calculate your private transit estimate\.","Used for work suggestions and schedule-clash checks."),
(r"Private transit calculation","Optional travel planning"),
(r"Selected: Minibus taxi & rail","Your own return-trip estimate"),
(r"~R60 return average","Enter your own estimate on a job"),
(r"This internal benchmark is stored on-device and is never shared with clients or gig organizers\.","Any travel estimate you enter stays on your device and is not shared with clients."),
(r"Specify active windows when you can accept gigs without manual confirmation\.","Set the times you prefer to work. Availability never applies for or accepts a job automatically.")],
"WK-08":[
(r"Review terms to confirm booking directly with client\.","The client confirmed your hire. Open the booking for your agreed terms and arrival details."),
(r"Review hire terms","View booking"),
(r"No worker selected","You were not selected"),
(r"Job IDs logged on-device","Your applications and bookings")],
"WK-09":[(r"Exact address unlocks on gig day while booking active","Exact address is available after confirmed hire while the booking remains active")],
"WK-11":[
(r"verified payment provider","selected payment provider"),
(r"Typically reviewed in 24[–-]48 hours\.","Timing depends on the selected provider."),
(r"Completed jobs will trigger direct provider bank transfers automatically\.","Payout can proceed only after the client's payment is collected; provider confirmation is a separate event."),
(r"Your status automatically updates once you return from the provider portal\.","After your return, Jeeker checks the provider's actual setup status.")],
"CL-01":[(r"to trigger payment collection","then review and make the payment")],
"CL-03":[
(r"Each worker is paid individually upon client confirmation of work\.","After confirming each worker's completion, the client makes that booking's payment. Collection and payout are confirmed separately."),
(r"cannot be altered once workers apply or are hired","are locked when the posting is published")],
"SH-06":[(r"3h ago","30m ago")],
}
WARM={"#f3fbfc":"#f7f7f2","#edf5f6":"#f1f1eb","#e7eff0":"#edeee6","#e1eaeb":"#e7e9df","#dce4e5":"#e1e4d8","#d3dcdc":"#d9dece"}
counts=[]
class Copy(HTMLParser):
 def __init__(self,sid):
  super().__init__(convert_charrefs=False);self.sid=sid;self.parts=[];self.skip=0
 def handle_starttag(self,t,a):
  if t in ("style",):self.skip+=1
  self.parts.append(self.get_starttag_text())
 def handle_startendtag(self,t,a):self.parts.append(self.get_starttag_text())
 def handle_endtag(self,t):
  self.parts.append("</"+t+">")
  if t=="style":self.skip=max(0,self.skip-1)
 def handle_data(self,d):
  if not self.skip:
   for pattern,new in RULES.get(self.sid,[]):
    d,n=re.subn(pattern,new,d,flags=re.I)
    if n:counts.append({"screen":self.sid,"pattern":pattern,"replacement":new,"matches":n})
  self.parts.append(d)
 def handle_entityref(self,n):self.parts.append("&"+n+";")
 def handle_charref(self,n):self.parts.append("&#"+n+";")
 def handle_comment(self,d):self.parts.append("<!--"+d+"-->")
 def handle_decl(self,d):self.parts.append("<!"+d+">")
for p in sorted((ROOT/"stitch/screens").glob("*.html")):
 sid=p.name[:5]
 if sid.startswith("AD-"):continue
 raw=p.read_text()
 raw=re.sub(r"<script\b[^>]*>[\s\S]*?</script>","",raw,flags=re.I)
 parser=Copy(sid);parser.feed(raw);html="".join(parser.parts)
 for a,b in WARM.items():html=re.sub(re.escape(a),b,html,flags=re.I)
 extra="""<link rel="stylesheet" href="../review-assets.css"><style>
body{background:#f7f7f2!important;color:#182021}
.truncate{overflow:visible!important;text-overflow:clip!important;white-space:normal!important}
.line-clamp-1,.line-clamp-2{-webkit-line-clamp:unset!important;overflow:visible!important}
</style>"""
 if sid=="CL-06":
  extra+="""<style>h1,h2,h3{overflow:visible!important;white-space:normal!important;min-width:0}
.flex:has(>div>h2){flex-wrap:wrap!important}
a:has(.material-symbols-outlined){white-space:normal}
</style>"""
 html=html.replace("</head>",extra+"</head>")
 html=html.replace("<body", "<body data-review-source=\"Stitch layout; locally consolidated copy and warm palette\"",1)
 (OUT/p.name).write_text(html)
(ROOT/"copy-adjustments.json").write_text(json.dumps(counts,indent=2)+"\n")
print(json.dumps({"consolidated_pages":len(list(OUT.glob("*.html"))),"copy_replacements":len(counts)}))
