"""backup_drill.sh 的 API 部分:准备数据、删文件、核对恢复结果、读备份状态。

    python3 backup_drill.py seed  <状态文件>     注册、设管理员(要 PSQL_URL)、传 5 个文件
    python3 backup_drill.py mutate <状态文件>    彻底删掉 b、d,再传 e
    python3 backup_drill.py verify <状态文件> <应有的文件,逗号分隔> <不该有的文件,逗号分隔>
    python3 backup_drill.py status <状态文件>    打印 adminBackup
"""
import hashlib
import json
import os
import subprocess
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import gql, upload  # noqa: E402

PASSWORD = "password123"


def files():
    big = (b"gopan-backup-drill-" * 400000)[:6 * 1024 * 1024]  # 6MB,超过内联大小,MinIO 会单独存 part 文件
    png = bytes.fromhex(
        "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
        "1f15c4890000000d49444154789c6360f8cfc0f01f0005000201e2d1a5ea0000000049454e44ae426082")
    return {
        "a.txt": b"alpha " * 1000,
        "b.bin": big,
        "c.png": png,
        "d.txt": b"delta " * 50,
    }


def login(st):
    return gql('mutation($u:String!,$p:String!){login(username:$u,password:$p){accessToken}}',
               {"u": st["user"], "p": PASSWORD})["login"]["accessToken"]


def seed(path):
    user = "drill_admin"
    tok = gql('mutation($u:String!,$p:String!){register(username:$u,password:$p){accessToken user{id}}}',
              {"u": user, "p": PASSWORD})["register"]["accessToken"]
    subprocess.run(["psql", os.environ["PSQL_URL"], "-qc", f"update users set is_admin = true where username = '{user}'"], check=True)
    st = {"user": user, "files": {}}
    for name, data in files().items():
        st["files"][name] = {"id": upload(name, data, None, tok), "sha256": hashlib.sha256(data).hexdigest()}
    json.dump(st, open(path, "w"))
    print("seed:", ", ".join(st["files"]))


def mutate(path):
    st = json.load(open(path))
    tok = login(st)
    gone = [st["files"][n]["id"] for n in ("b.bin", "d.txt")]
    gql("mutation($ids:[ID!]!){deleteNodes(ids:$ids)}", {"ids": gone}, tok)
    gql("mutation($ids:[ID!]!){purgeNodes(ids:$ids)}", {"ids": gone}, tok)
    data = b"echo " * 300
    st["files"]["e.txt"] = {"id": upload("e.txt", data, None, tok), "sha256": hashlib.sha256(data).hexdigest()}
    json.dump(st, open(path, "w"))
    print("mutate:删了 b.bin、d.txt,传了 e.txt")


def verify(path, want, absent):
    st = json.load(open(path))
    tok = login(st)
    names = {}
    cursor = None
    while True:
        page = gql("query($c:String){children(cursor:$c){items{id name sha256 downloadUrl} nextCursor}}", {"c": cursor}, tok)["children"]
        for it in page["items"]:
            names[it["name"]] = it
        cursor = page.get("nextCursor")
        if not cursor:
            break
    bad = []
    for n in [x for x in want.split(",") if x]:
        it = names.get(n)
        if not it:
            bad.append(f"{n} 不在列表里")
            continue
        body = urllib.request.urlopen(it["downloadUrl"]).read()
        got = hashlib.sha256(body).hexdigest()
        if got != st["files"][n]["sha256"]:
            bad.append(f"{n} 字节不对")
    for n in [x for x in absent.split(",") if x]:
        if n in names:
            bad.append(f"{n} 不该在")
    if bad:
        print("verify 失败:", ";".join(bad))
        sys.exit(1)
    print(f"verify 通过:{want} 都在且 sha256 一致;{absent or '无'} 不在")


def status(path):
    st = json.load(open(path))
    tok = login(st)
    q = """{adminBackup{lastOkAt stale problem problemLevel lastRun{startedAt finishedAt ok error mode localBytes dbBytes
           offsite{target ok error lastOkAt freeBytes totalBytes usedBytes snapshots oldest newest}}}}"""
    print(json.dumps(gql(q, None, tok)["adminBackup"], ensure_ascii=False))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "verify":
        verify(sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else "")
    else:
        {"seed": seed, "mutate": mutate, "status": status}[cmd](sys.argv[2])
