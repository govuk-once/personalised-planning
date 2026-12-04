import { Duration } from "aws-cdk-lib";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import type * as amplify from "aws-cdk-lib/aws-amplify";
import * as sns from "aws-cdk-lib/aws-sns";
import { EmailSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { visitsAlarmName } from "../settings/resource-names.js";

function requests(app: amplify.CfnApp): cloudwatch.Metric {
  return new cloudwatch.Metric({
    namespace: "AWS/AmplifyHosting",
    metricName: "Requests",
    dimensionsMap: {
      App: app.attrAppId,
    },
    statistic: cloudwatch.Stats.SUM,
    period: Duration.minutes(1),
  });
}

type Notice = {
  url: string;
  email: string;
};

export function visitsAlarm(
  scope: Construct,
  settings: CloneSettings,
  app: amplify.CfnApp,
  notice: Notice,
): cloudwatch.Alarm {
  const name = visitsAlarmName(settings.prefix);
  const threshold = Number(settings.alarmRequests);
  const metric = requests(app);
  const email = new EmailSubscription(notice.email);
  const visits = `${threshold} or more requests in a minute`;
  const link = `[open its website](${notice.url})`;
  const alarmDescription = `**${settings.name}** had ${visits}: ${link}`;

  const topic = new sns.Topic(scope, "VisitsTopic", {
    topicName: name,
    displayName: `${settings.name} website visits`,
  });

  const alarm = new cloudwatch.Alarm(scope, "VisitsAlarm", {
    alarmName: name,
    alarmDescription,
    metric,
    threshold,
    comparisonOperator:
      cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    evaluationPeriods: 1,
    datapointsToAlarm: 1,
    treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
  });

  const notify = new SnsAction(topic);

  topic.addSubscription(email);
  alarm.addAlarmAction(notify);

  return alarm;
}
