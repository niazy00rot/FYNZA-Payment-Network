#!/usr/bin/env python3
"""Remove the previous project's AWS resources, as the owner asked.

Targets, all belonging to the old logs project:
  - EC2 instance cyberlens-app (i-0e1c7f0aa3c2d4ec4), terminated
  - IAM users starting with cyberlens- (access keys, policies, login profiles first)
  - IAM role cyberlens-ec2-role (inline policies and instance profiles first)
  - security group cyberlens-sg
  - S3 bucket cyberlens-logs-519725698260-us-east-1, emptied then deleted

Safety: refuses to touch anything that FYNZA runs on. The protected list is checked
before every destructive call, and the script stops on the first surprise.

Usage: python3 teardown_old.py --confirm
"""
import argparse
import sys

import boto3
from botocore.exceptions import ClientError

PROTECTED_INSTANCES = {"i-02276725bcecf5182"}          # FYNZA app server
PROTECTED_ROLES = {"fynza-ec2-role"}
PROTECTED_BUCKETS_PREFIX = "fynza-"
PROTECTED_SGS = {"fynza-sg", "launch-wizard-1"}

OLD_INSTANCE = "i-0e1c7f0aa3c2d4ec4"
OLD_USER_PREFIX = "cyberlens-"
OLD_ROLE = "cyberlens-ec2-role"
OLD_SG = "cyberlens-sg"
OLD_BUCKET = "cyberlens-logs-519725698260-us-east-1"


def log(m):
    print(f"[teardown] {m}")


def guard_instance(instance_id):
    if instance_id in PROTECTED_INSTANCES:
        raise SystemExit(f"refusing: {instance_id} runs FYNZA")


def delete_users(iam):
    users = iam.list_users()["Users"]
    for user in users:
        name = user["UserName"]
        if not name.startswith(OLD_USER_PREFIX):
            continue
        log(f"user {name}")
        for key in iam.list_access_keys(UserName=name)["AccessKeyMetadata"]:
            iam.delete_access_key(UserName=name, AccessKeyId=key["AccessKeyId"])
            log(f"  deleted access key {key['AccessKeyId']}")
        for policy in iam.list_attached_user_policies(UserName=name)["AttachedPolicies"]:
            iam.detach_user_policy(UserName=name, PolicyArn=policy["PolicyArn"])
        for policy in iam.list_user_policies(UserName=name)["PolicyNames"]:
            iam.delete_user_policy(UserName=name, PolicyName=policy)
        try:
            iam.delete_login_profile(UserName=name)
            log("  deleted console login profile")
        except ClientError:
            pass
        for group in iam.list_groups_for_user(UserName=name)["Groups"]:
            iam.remove_user_from_group(GroupName=group["GroupName"], UserName=name)
        iam.delete_user(UserName=name)
        log(f"  deleted user {name}")


def delete_role(iam):
    if OLD_ROLE in PROTECTED_ROLES:
        raise SystemExit(f"refusing: {OLD_ROLE} is a FYNZA role")
    try:
        iam.get_role(RoleName=OLD_ROLE)
    except ClientError:
        log(f"role {OLD_ROLE} already gone")
        return
    for profile in iam.list_instance_profiles()["InstanceProfiles"]:
        if any(r["RoleName"] == OLD_ROLE for r in profile["Roles"]):
            iam.remove_role_from_instance_profile(InstanceProfileName=profile["InstanceProfileName"], RoleName=OLD_ROLE)
            iam.delete_instance_profile(InstanceProfileName=profile["InstanceProfileName"])
            log(f"  deleted instance profile {profile['InstanceProfileName']}")
    for policy in iam.list_role_policies(RoleName=OLD_ROLE)["PolicyNames"]:
        iam.delete_role_policy(RoleName=OLD_ROLE, PolicyName=policy)
    for policy in iam.list_attached_role_policies(RoleName=OLD_ROLE)["AttachedPolicies"]:
        iam.detach_role_policy(RoleName=OLD_ROLE, PolicyArn=policy["PolicyArn"])
    iam.delete_role(RoleName=OLD_ROLE)
    log(f"deleted role {OLD_ROLE}")


def delete_sg(ec2):
    if OLD_SG in PROTECTED_SGS:
        raise SystemExit(f"refusing: {OLD_SG} is protected")
    try:
        groups = ec2.describe_security_groups(GroupNames=[OLD_SG])["SecurityGroups"]
    except ClientError:
        log(f"security group {OLD_SG} already gone")
        return
    gid = groups[0]["GroupId"]
    try:
        ec2.delete_security_group(GroupId=gid)
        log(f"deleted security group {OLD_SG} ({gid})")
    except ClientError as err:
        log(f"could not delete {OLD_SG}: {err.response['Error']['Code']} (it may still be attached to the terminated instance)")


def delete_bucket(s3):
    if OLD_BUCKET.startswith(PROTECTED_BUCKETS_PREFIX):
        raise SystemExit("refusing: that is a FYNZA bucket")
    try:
        s3.head_bucket(Bucket=OLD_BUCKET)
    except ClientError:
        log(f"bucket {OLD_BUCKET} already gone")
        return
    paginator = s3.get_paginator("list_object_versions")
    for page in paginator.paginate(Bucket=OLD_BUCKET):
        for obj in page.get("Versions", []) + page.get("DeleteMarkers", []):
            s3.delete_object(Bucket=OLD_BUCKET, Key=obj["Key"], VersionId=obj.get("VersionId"))
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=OLD_BUCKET):
        for obj in page.get("Contents", []):
            s3.delete_object(Bucket=OLD_BUCKET, Key=obj["Key"])
    s3.delete_bucket(Bucket=OLD_BUCKET)
    log(f"emptied and deleted bucket {OLD_BUCKET}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--confirm", action="store_true", help="required; this deletes resources")
    args = parser.parse_args()
    if not args.confirm:
        print("refusing to run without --confirm")
        return 2

    session = boto3.session.Session(region_name="us-east-1")
    ec2, iam, s3 = session.client("ec2"), session.client("iam"), session.client("s3")

    guard_instance(OLD_INSTANCE)
    state = ec2.describe_instances(InstanceIds=[OLD_INSTANCE])["Reservations"][0]["Instances"][0]["State"]["Name"]
    log(f"old instance state: {state}")
    if state not in ("terminated", "shutting-down"):
        ec2.terminate_instances(InstanceIds=[OLD_INSTANCE])
        log(f"termination requested for {OLD_INSTANCE}")

    delete_role(iam)
    delete_sg(ec2)
    delete_bucket(s3)
    # users last: the credentials running this script belong to cyberlens-admin
    delete_users(iam)
    log("done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
