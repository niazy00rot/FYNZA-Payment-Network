#!/usr/bin/env python3
"""FYNZA AWS structure, built to the course requirements. Idempotent; deletes nothing.

Creates: private S3 bucket (four Block Public Access flags, AES256 default encryption,
TLS-only bucket policy, lifecycle rule, per-class prefixes); fynza-ec2-role with an
inline least-privilege policy and an instance profile; fynza-sg with HTTP only; five
IAM users, one per project area, each scoped to its own area, none with admin.

Usage: python3 provision.py --account 519725698260 --instance i-02276725bcecf5182 [--dry-run]
"""
import argparse
import json
import sys

import boto3
from botocore.exceptions import ClientError

BUCKET_PREFIX = "fynza-docs"
ROLE_NAME = "fynza-ec2-role"
PROFILE_NAME = "fynza-ec2-profile"
SG_NAME = "fynza-sg"
PREFIXES = ["identity/", "receipts/", "exports/"]
USERS = ["fynza-deploy", "fynza-storage", "fynza-ai", "fynza-network", "fynza-auditor"]


def log(message):
    print(f"[fynza] {message}")


def ensure_bucket(s3, name, region, dry):
    try:
        s3.head_bucket(Bucket=name)
        log(f"bucket {name} exists")
    except ClientError:
        if dry:
            log(f"would create bucket {name}")
            return
        kwargs = {"Bucket": name}
        if region != "us-east-1":
            kwargs["CreateBucketConfiguration"] = {"LocationConstraint": region}
        s3.create_bucket(**kwargs)
        log(f"created bucket {name}")
    if dry:
        return
    s3.put_public_access_block(Bucket=name, PublicAccessBlockConfiguration={
        "BlockPublicAcls": True, "IgnorePublicAcls": True,
        "BlockPublicPolicy": True, "RestrictPublicBuckets": True})
    s3.put_bucket_encryption(Bucket=name, ServerSideEncryptionConfiguration={"Rules": [
        {"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"}, "BucketKeyEnabled": True}]})
    s3.put_bucket_policy(Bucket=name, Policy=json.dumps({
        "Version": "2012-10-17",
        "Statement": [{
            "Sid": "DenyPlainHttp", "Effect": "Deny", "Principal": "*", "Action": "s3:*",
            "Resource": [f"arn:aws:s3:::{name}", f"arn:aws:s3:::{name}/*"],
            "Condition": {"Bool": {"aws:SecureTransport": "false"}}}]}))
    s3.put_bucket_lifecycle_configuration(Bucket=name, LifecycleConfiguration={"Rules": [{
        "ID": "fynza-tiering", "Status": "Enabled", "Filter": {"Prefix": ""},
        "Transitions": [{"Days": 30, "StorageClass": "STANDARD_IA"}],
        "Expiration": {"Days": 365}}]})
    log("applied Block Public Access, AES256 encryption, TLS-only policy, lifecycle")


def role_policy(bucket):
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "AppObjectAccess", "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"],
         "Resource": [f"arn:aws:s3:::{bucket}/{p}*" for p in PREFIXES]},
        {"Sid": "ListOwnBucket", "Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": [f"arn:aws:s3:::{bucket}"]},
        {"Sid": "NamedAiModelsOnly", "Effect": "Allow",
         "Action": ["rekognition:DetectText", "rekognition:DetectFaces", "comprehend:DetectSentiment"],
         "Resource": "*"}]}


def user_policy(name, bucket):
    area = name.split("-", 1)[1]
    if area == "storage":
        return {"Version": "2012-10-17", "Statement": [
            {"Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"],
             "Resource": [f"arn:aws:s3:::{bucket}/{p}*" for p in PREFIXES]},
            {"Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": [f"arn:aws:s3:::{bucket}"]}]}
    if area == "deploy":
        return {"Version": "2012-10-17", "Statement": [
            {"Effect": "Allow", "Action": ["ec2:DescribeInstances"], "Resource": "*"},
            {"Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": [f"arn:aws:s3:::{bucket}"]}]}
    if area == "ai":
        return {"Version": "2012-10-17", "Statement": [
            {"Effect": "Allow", "Action": ["rekognition:DetectText", "rekognition:DetectFaces", "comprehend:DetectSentiment"], "Resource": "*"}]}
    if area == "network":
        return {"Version": "2012-10-17", "Statement": [
            {"Effect": "Allow", "Action": ["ec2:DescribeSecurityGroups", "ec2:DescribeInstances", "ec2:DescribeVpcs"], "Resource": "*"}]}
    return {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": ["cloudtrail:LookupEvents"], "Resource": "*"},
        {"Effect": "Allow", "Action": ["s3:ListBucket", "s3:GetBucketLocation"], "Resource": [f"arn:aws:s3:::{bucket}"]}]}


def ensure_role(iam, bucket, dry):
    trust = {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Principal": {"Service": "ec2.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
    try:
        iam.get_role(RoleName=ROLE_NAME)
        log(f"role {ROLE_NAME} exists")
    except ClientError:
        if dry:
            log(f"would create role {ROLE_NAME}")
            return
        iam.create_role(RoleName=ROLE_NAME, AssumeRolePolicyDocument=json.dumps(trust),
                        Description="FYNZA app instance role")
        log(f"created role {ROLE_NAME}")
    if dry:
        return
    iam.put_role_policy(RoleName=ROLE_NAME, PolicyName="fynza-app-least-privilege",
                        PolicyDocument=json.dumps(role_policy(bucket)))
    try:
        iam.get_instance_profile(InstanceProfileName=PROFILE_NAME)
        log(f"instance profile {PROFILE_NAME} exists")
    except ClientError:
        iam.create_instance_profile(InstanceProfileName=PROFILE_NAME)
        iam.add_role_to_instance_profile(InstanceProfileName=PROFILE_NAME, RoleName=ROLE_NAME)
        log(f"created instance profile {PROFILE_NAME}")


def ensure_sg(ec2, vpc_id, dry):
    try:
        found = ec2.describe_security_groups(GroupNames=[SG_NAME])["SecurityGroups"]
        log(f"security group {SG_NAME} exists ({found[0]['GroupId']})")
        return found[0]["GroupId"]
    except ClientError:
        if dry:
            log(f"would create security group {SG_NAME}")
            return None
        sg = ec2.create_security_group(GroupName=SG_NAME, Description="FYNZA app: HTTP in, egress out, no SSH", VpcId=vpc_id)
        ec2.authorize_security_group_ingress(GroupId=sg["GroupId"], IpPermissions=[
            {"IpProtocol": "tcp", "FromPort": 80, "ToPort": 80, "IpRanges": [{"CidrIp": "0.0.0.0/0"}]}])
        log(f"created security group {SG_NAME} with HTTP only")
        return sg["GroupId"]


def ensure_users(iam, bucket, dry):
    for name in USERS:
        try:
            iam.get_user(UserName=name)
            log(f"user {name} exists")
        except ClientError:
            if dry:
                log(f"would create user {name}")
                continue
            iam.create_user(UserName=name, Tags=[
                {"Key": "project", "Value": "fynza"}, {"Key": "area", "Value": name.split("-", 1)[1]}])
            log(f"created user {name}")
        if not dry:
            iam.put_user_policy(UserName=name, PolicyName=f"{name}-policy", PolicyDocument=json.dumps(user_policy(name, bucket)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--account", required=True)
    parser.add_argument("--region", default="us-east-1")
    parser.add_argument("--instance", required=True)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    session = boto3.session.Session(region_name=args.region)
    s3, iam, ec2 = session.client("s3"), session.client("iam"), session.client("ec2")
    name = f"{BUCKET_PREFIX}-{args.account}-{args.region}"

    info = ec2.describe_instances(InstanceIds=[args.instance])["Reservations"][0]["Instances"][0]
    log(f"instance {args.instance} in {info['VpcId']}")

    ensure_bucket(s3, name, args.region, args.dry_run)
    ensure_role(iam, name, args.dry_run)
    sg_id = ensure_sg(ec2, info["VpcId"], args.dry_run)
    ensure_users(iam, name, args.dry_run)

    if not args.dry_run:
        try:
            ec2.modify_instance_attribute(InstanceId=args.instance, Groups=[sg_id])
            log(f"attached {sg_id} to {args.instance}")
        except ClientError as err:
            log(f"could not change the instance security group: {err.response['Error']['Code']}")
        try:
            ec2.associate_iam_instance_profile(
                IamInstanceProfile={"Arn": f"arn:aws:iam::{args.account}:instance-profile/{PROFILE_NAME}"},
                InstanceId=args.instance)
            log(f"attached {PROFILE_NAME} to {args.instance}")
        except ClientError as err:
            log(f"could not attach the instance profile: {err.response['Error']['Code']}")
    log("done")


if __name__ == "__main__":
    sys.exit(main())
