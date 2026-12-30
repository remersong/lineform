import sqlite3,glob,json
S=__import__('os').environ['DEMO_WORK']
ids=json.load(open(S+"/rec/ids.json"))["ids"]
f=[f for f in glob.glob(S+"/rec/state/**/*.sqlite",recursive=True) if sqlite3.connect(f).execute("select 1 from sqlite_master where name='documents'").fetchone()][0]
c=sqlite3.connect(f,timeout=10); cols=lambda t:[r[1] for r in c.execute(f"pragma table_info({t})")]
print("deployments:",cols("deployments"))
ago=lambda d:f"strftime('%Y-%m-%dT%H:%M:%fZ','now','-{d} minutes')"
g=ids["good-dog"]; order=[r[0] for r in c.execute("select id from deployments where app_id=? order by created_at",(g,))]
for i,m in zip(order,[60*24*12,60*24*9,60*24*4,140]): c.execute(f"update deployments set created_at={ago(m)} where id=?",(i,))
for n,a in enumerate(["pedalboard","window-seat","et-tu","marquee"]): c.execute(f"update deployments set created_at={ago(60*24*(6+5*n))} where app_id=?",(ids[a],))
for t in ["app_members","app_requests"]:
    k=[x for x in cols(t) if x.endswith("_at")]; 
    for x in k: c.execute(f"update {t} set {x}={ago(60*24*3 if t=='app_members' else 95)} where {x} is not null")
print("apps:",[x for x in cols("apps") if x.endswith("_at")])
for n,a in enumerate(["good-dog","et-tu","window-seat","marquee","pedalboard"]):
    for x in cols("apps"):
        if x in ("created_at","updated_at"): c.execute(f"update apps set {x}={ago(60*24*(40-n))} where id=?",(ids[a],))
c.execute("update documents set created_at=coalesce(json_extract(data,'$.at'),created_at) where collection in ('log','wraps')")
c.commit(); print("dated")
