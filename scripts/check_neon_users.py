import psycopg2, json, os
from dotenv import load_dotenv
load_dotenv('.env')
conn = psycopg2.connect(os.getenv('DATABASE_URL_UNPOOLED'), connect_timeout=10)
cur = conn.cursor()
cur.execute("SELECT rows FROM kv_store WHERE table_name='users'")
row = cur.fetchone()
if row:
    users = row[0] if isinstance(row[0], list) else json.loads(row[0])
    for u in users:
        print(f"{u['id']} | {u['full_name']} | {u['email']} | roles={u.get('roles')} | active={u.get('is_active')}")
conn.close()
