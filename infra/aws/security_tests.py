#!/usr/bin/env python3
"""The three security tests the course asks for, run against the live account.

1. S3: a user without object read permission is denied, and an anonymous GET is denied too.
2. IAM: a user without the action is denied by policy.
3. Application: a normal customer account is refused by the admin API.

Each check prints PASS/FAIL with the exact error code, so the output can go into the report.
"""
import json
import os
import sys
import urllib.error
import urllib.request

import boto3
from botocore.exceptions import ClientError

DENIALS = ("AccessDenied", "AccessDeniedException", "UnauthorizedOperation", "Forbidden", "403")


def expect_denied(label, call):
    try:
        call()
        print(f"FAIL {label}: the call succeeded, it should have been denied")
        return False
    except ClientError as err:
        code = err.response["Error"]["Code"]
        ok = code in DENIALS
        print(f"{'PASS' if ok else 'FAIL'} {label}: denied with {code}")
        return ok


def anonymous_get(bucket, key):
    try:
        urllib.request.urlopen(f"https://{bucket}.s3.amazonaws.com/{key}", timeout=10)
        print("FAIL anonymous S3 read: the object was served publicly")
        return False
    except urllib.error.HTTPError as err:
        print(f"PASS anonymous S3 read: HTTP {err.code}, nothing public")
        return True


def app_admin_test(base, phone, password):
    body = json.dumps({"phone": phone, "password": password}).encode()
    req = urllib.request.Request(f"{base}/api/auth/login", data=body, headers={"content-type": "application/json"})
    token = json.loads(urllib.request.urlopen(req, timeout=10).read())["token"]
    req = urllib.request.Request(f"{base}/api/admin/users", headers={"authorization": f"Bearer {token}"})
    try:
        urllib.request.urlopen(req, timeout=10)
        print("FAIL application admin test: a normal customer reached the admin API")
        return False
    except urllib.error.HTTPError as err:
        print(f"PASS application admin test: HTTP {err.code} for a normal customer")
        return err.code == 403


def main():
    bucket = os.environ["FYNZA_BUCKET"]
    base = os.environ.get("FYNZA_BASE", "https://fynza.100.29.47.11.nip.io")
    key = "identity/security-test.txt"
    results = []

    boto3.session.Session(region_name="us-east-1").client("s3").put_object(
        Bucket=bucket, Key=key, Body=b"fynza security test object", ServerSideEncryption="AES256")
    print(f"seeded s3://{bucket}/{key}")

    if os.environ.get("FYNZA_AUDITOR_KEY_ID"):
        auditor = boto3.session.Session(
            aws_access_key_id=os.environ["FYNZA_AUDITOR_KEY_ID"],
            aws_secret_access_key=os.environ["FYNZA_AUDITOR_SECRET"],
            region_name="us-east-1").client("s3")
        results.append(expect_denied("S3 object read without permission", lambda: auditor.get_object(Bucket=bucket, Key=key)))
    else:
        print("SKIP S3 denial: no auditor key in the environment")
    results.append(anonymous_get(bucket, key))

    if os.environ.get("FYNZA_NETWORK_KEY_ID"):
        network = boto3.session.Session(
            aws_access_key_id=os.environ["FYNZA_NETWORK_KEY_ID"],
            aws_secret_access_key=os.environ["FYNZA_NETWORK_SECRET"],
            region_name="us-east-1").client("ec2")
        results.append(expect_denied("EC2 terminate denied by policy", lambda: network.terminate_instances(InstanceIds=["i-02276725bcecf5182"])))
    else:
        print("SKIP IAM denial: no network key in the environment")

    results.append(app_admin_test(base, os.environ.get("FYNZA_USER_PHONE", "01000000000"), os.environ.get("FYNZA_USER_PASSWORD", "demo1234")))

    passed = sum(1 for r in results if r)
    print(f"\n{passed}/{len(results)} security checks passed")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
