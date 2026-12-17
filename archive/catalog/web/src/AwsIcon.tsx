import { Box, Database, Shield } from "lucide-react";

const names = new Set([
  "msk",
  "cache",
  "ec2",
  "asg",
  "alb",
  "aurora",
  "s3",
  "waf",
  "igw",
  "nat",
  "vpc",
  "kms",
  "iam",
  "cognito",
  "appsync",
  "lambda",
  "dynamodb",
  "cloudfront",
  "stepfunctions",
  "cloudformation",
  "fargate",
  "ecr",
  "cloudwatch",
  "secrets",
  "user",
  "internet",
  "vpn",
  "ssm",
]);
const aliases: Record<string, string> = {
  compute: "ec2",
  storage: "s3",
  database: "aurora",
  launch: "ec2",
  targets: "alb",
  listener: "alb",
  profile: "iam",
  logs: "cloudwatch",
  bucket: "s3",
  lock: "s3",
  cluster: "aurora",
  instances: "aurora",
};

export default function AwsIcon({
  name,
  size = 32,
}: {
  name: string;
  size?: number;
}) {
  const key = name.toLowerCase();
  const id = aliases[key] ?? key;
  const style = { width: size, height: size, flexShrink: 0 };
  if (names.has(id))
    return <img alt="" src={`/icons/${id}.svg`} style={style} />;
  const Icon = id === "oracle" ? Database : id === "sg" ? Shield : Box;
  return <Icon aria-hidden style={style} />;
}
