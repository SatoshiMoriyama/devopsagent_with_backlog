import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cdk from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

export class Ec2DemoStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // VPC（パブリック + プライベートサブネット、NAT Gateway 1つ）
    const vpc = new ec2.Vpc(this, 'DemoVpc', {
      maxAzs: 1,
      natGateways: 1,
      subnetConfiguration: [
        {
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 24,
        },
        {
          name: 'Private',
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
          cidrMask: 24,
        },
      ],
    });

    // EC2用セキュリティグループ（アウトバウンドのみ許可、インバウンドなし）
    const sg = new ec2.SecurityGroup(this, 'Ec2Sg', {
      vpc,
      description: 'Security group for demo EC2 instance',
      allowAllOutbound: true,
    });

    // SSM Session Manager用のIAMロール
    const role = new iam.Role(this, 'Ec2Role', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'AmazonSSMManagedInstanceCore',
        ),
      ],
    });

    // EC2インスタンス（Amazon Linux 2023、t3.micro）
    const instance = new ec2.Instance(this, 'DemoInstance', {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T3,
        ec2.InstanceSize.MICRO,
      ),
      machineImage: ec2.MachineImage.latestAmazonLinux2023(),
      securityGroup: sg,
      role,
    });

    // UserDataでstressコマンドをインストール
    instance.addUserData('dnf install -y stress');

    // 出力
    new cdk.CfnOutput(this, 'InstanceId', {
      value: instance.instanceId,
      description: 'EC2 Instance ID',
    });
  }
}
