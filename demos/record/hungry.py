"""Undo the meals and walks logged while filming, so the dog is hungry again."""
import sqlite3,glob,json
S=__import__('os').environ['DEMO_WORK']
g=json.load(open(S+"/rec/ids.json"))["ids"]["good-dog"]
f=[f for f in glob.glob(S+"/rec/state/**/*.sqlite",recursive=True) if sqlite3.connect(f).execute("select 1 from sqlite_master where name='documents'").fetchone()][0]
c=sqlite3.connect(f,timeout=10); n=c.execute("delete from documents where app_id=? and collection='log' and json_extract(data,'$.at') > strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 minutes')",(g,)).rowcount
for k,h in (("fed",10),("walk",2)): c.execute(f"update documents set data=json_set(data,'$.at',strftime('%Y-%m-%dT%H:%M:%fZ','now','-{h} hours')) where rowid=(select rowid from documents where app_id=? and collection='log' and json_extract(data,'$.kind')=? order by json_extract(data,'$.at') desc limit 1)",(g,k))
c.commit(); print("removed",n)
