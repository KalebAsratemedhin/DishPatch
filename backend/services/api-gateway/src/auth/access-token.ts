import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  accessTokenClaimsSchema,
  CUSTOMER_TOKEN_AUDIENCE,
  customerTokenClaimsSchema,
  type AccessTokenClaims,
  type CustomerTokenClaims,
} from '@dishpatch/contracts';
import { jwtVerify } from 'jose';

/** Verifies an access token from identity-service. Null when invalid or expired. */
export async function verifyAccessToken(
  token: string,
  secret: Uint8Array,
): Promise<AccessTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
    });
    const claims = accessTokenClaimsSchema.safeParse(payload);
    return claims.success ? claims.data : null;
  } catch {
    return null;
  }
}

/** Verifies a storefront customer's access token (its own audience). Null when invalid or expired. */
export async function verifyCustomerToken(
  token: string,
  secret: Uint8Array,
): Promise<CustomerTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
      issuer: ACCESS_TOKEN_ISSUER,
      audience: CUSTOMER_TOKEN_AUDIENCE,
    });
    const claims = customerTokenClaimsSchema.safeParse(payload);
    return claims.success ? claims.data : null;
  } catch {
    return null;
  }
}
