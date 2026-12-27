#!/usr/bin/env python3
"""Deploy the app without SSH: tar the source, upload to S3, rebuild on the instance through SSM."""
import json, os, subprocess, sys, tarfile, time
import boto3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
INSTANCE = "i-02276725bcecf5182"
BUCKET = "fynza-docs-519725698260-us-east-1"
KEY = "exports/deploy/fynza-src.tgz"
REMOTE = "/opt/transec/transec"
EXCLUDE = {"node_modules", ".git", "dist", "screenshots", ".cache"}

def pack(path):
    with tarfile.open(path, "w:gz") as t:
        for base, dirs, files in os.walk(ROOT):
            dirs[:] = [d for d in dirs if d not in EXCLUDE]
            for f in files:
                full = os.path.join(base, f)
                rel = os.path.relpath(full, ROOT)
                if rel.endswith(".tgz") or "/downloads/" in full:
                    continue
                t.add(full, arcname=rel)
    return os.path.getsize(path)

def main():
    s3 = boto3.client("s3", region_name="us-east-1"); ssm = boto3.client("ssm", region_name="us-east-1")
    tgz = "/tmp/fynza-src.tgz"
    size = pack(tgz)
    print(f"packed {size/1e6:.1f} MB")
    s3.upload_file(tgz, BUCKET, KEY)
    print("uploaded to s3://%s/%s" % (BUCKET, KEY))
    script = f"""set -e
cd /opt/transec
aws s3 cp s3://{BUCKET}/{KEY} ./fynza-src.tgz
mkdir -p {REMOTE}
tar -xzf fynza-src.tgz -C {REMOTE}
cd {REMOTE}
docker build -t transec:latest .
docker compose up -d --force-recreate
sleep 4
docker compose ps
curl -s -o /dev/null -w 'local health %{{http_code}}\\n' http://127.0.0.1/api/health || true
"""
    r = ssm.send_command(InstanceIds=[INSTANCE], DocumentName="AWS-RunShellScript",
                         Parameters={"commands": [script]}, Comment="fynza deploy",
                         TimeoutSeconds=900)
    cid = r["Command"]["CommandId"]
    print("ssm command", cid)
    for _ in range(150):
        time.sleep(4)
        out = ssm.get_command_invocation(CommandId=cid, InstanceId=INSTANCE)
        if out["Status"] in ("Success", "Failed", "Cancelled", "TimedOut"):
            print("status", out["Status"])
            print(out.get("StandardOutputContent", "")[-2500:])
            print(out.get("StandardErrorContent", "")[-1500:])
            return 0 if out["Status"] == "Success" else 1
    print("timeout waiting for ssm")
    return 1

if __name__ == "__main__":
    sys.exit(main())
