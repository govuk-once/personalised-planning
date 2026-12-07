import os
from contextlib import asynccontextmanager

import httpx2
from botocore.auth import SigV4Auth
from botocore.awsrequest import AWSRequest
from botocore.session import Session
from mcp.client.streamable_http import streamable_http_client
from mcp.shared._httpx_utils import create_mcp_http_client

SERVICE = "bedrock-agentcore"


class GatewayIamAuth(httpx2.Auth):
    requires_request_body = True

    def __init__(self, region: str):
        self.region = region
        self.session = Session()

    def auth_flow(self, request: httpx2.Request):
        signed = self._signed_headers(request)
        request.headers.update(signed)
        yield request

    def _signed_headers(self, request: httpx2.Request) -> dict[str, str]:
        found = self.session.get_credentials()
        if found is None:
            raise RuntimeError("No AWS credentials to sign the gateway call with")

        credentials = found.get_frozen_credentials()
        signer = SigV4Auth(credentials, SERVICE, self.region)

        unsigned = AWSRequest(
            method=request.method,
            url=str(request.url),
            data=request.content,
        )

        signer.add_auth(unsigned)

        return dict(unsigned.headers)


@asynccontextmanager
async def _signed_client(url: str, auth: httpx2.Auth):
    async with create_mcp_http_client(auth=auth) as client:
        async with streamable_http_client(url, http_client=client) as streams:
            yield streams


def gateway_client(url: str):
    if os.getenv("GRAPH_GATEWAY_AUTH") != "aws_iam":
        return streamable_http_client(url)

    region = os.getenv("AWS_REGION", "eu-west-2")

    return _signed_client(url, GatewayIamAuth(region))
