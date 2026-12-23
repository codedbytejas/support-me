import { Account, Address, rpc, StrKey, xdr } from "@stellar/stellar-sdk";
import { afterAll, afterEach, describe, it, expect, vi } from "vitest";
import {
  parseContractError,
  sendDonation,
  CHARGE_ERRORS,
  CONTRACT_ERRORS,
  REGISTRY_ERRORS,
} from "../contract";

const { donationId, registryId } = vi.hoisted(() => {
  const donationId = "CAO2UABEB4A3EYFTWCMOSTFAUZ5FBSFRESQGWQHOLASZ3RHDCQHQG2LP";
  const registryId = "CB6PH7KYI3UHAUNYIJVCV7CT6BOBROLSR4LSZB3WSGFOYOW6JFAF5NDU";
  vi.stubEnv("NEXT_PUBLIC_DONATION_CONTRACT_ID", donationId);
  vi.stubEnv("NEXT_PUBLIC_CREATOR_REGISTRY_CONTRACT_ID", registryId);
  return { donationId, registryId };
});

afterEach(() => vi.restoreAllMocks());
afterAll(() => vi.unstubAllEnvs());

function contractErrorEvent(contractId: string, code: number) {
  return new xdr.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event: new xdr.ContractEvent({
      ext: new xdr.ExtensionPoint(0),
      contractId: new Address(contractId).toScAddress().contractId(),
      type: xdr.ContractEventType.diagnostic(),
      body: new xdr.ContractEventBody(0, new xdr.ContractEventV0({
        topics: [xdr.ScVal.scvSymbol("error"), xdr.ScVal.scvError(xdr.ScError.sceContract(code))],
        data: xdr.ScVal.scvVoid(),
      })),
    }),
  });
}

describe("parseContractError", () => {
  it("parses Soroban Error(Contract, #N) patterns correctly for DonationError", () => {
    expect(parseContractError("HostError: Error(Contract, #5)")).toBe(
      CONTRACT_ERRORS[5],
    );
    expect(parseContractError("Error(Contract, #7)")).toBe(CONTRACT_ERRORS[7]);
    expect(parseContractError("Transaction failed: Error(Contract, 8)")).toBe(
      CONTRACT_ERRORS[8],
    );
    // Code 9 is intentionally unused in DonationError; codes 10+ must not be shifted
    expect(CONTRACT_ERRORS[9]).toBeUndefined();
    expect(parseContractError("Error(Contract, #9)")).toBeNull();
    expect(parseContractError("Error(Contract, #10)")).toBe(
      "Donation amount is below the minimum limit.",
    );
    expect(parseContractError("Error(Contract, #11)")).toBe(
      "Donation amount exceeds the maximum limit.",
    );
    expect(parseContractError("Error(Contract, #12)")).toBe(
      "Subscription is not due for renewal yet.",
    );
    expect(parseContractError("Error(Contract, #13)")).toBe(
      "Subscription is not active.",
    );
    expect(parseContractError("Error(Contract, #14)")).toBe(
      "Subscription not found.",
    );
    expect(parseContractError("Error(Contract, #27)")).toBe(
      "Arithmetic overflow or underflow.",
    );
  });

  it("maps DonationError codes 28-34 including ProposalExpired and SelfDonation (#659)", () => {
    expect(parseContractError("Error(Contract, #28)")).toBe(CONTRACT_ERRORS[28]);
    expect(parseContractError("Error(Contract, #29)")).toBe(CONTRACT_ERRORS[29]);
    expect(parseContractError("Error(Contract, #30)")).toBe(CONTRACT_ERRORS[30]);
    expect(parseContractError("Error(Contract, #31)")).toBe(CONTRACT_ERRORS[31]);
    expect(parseContractError("Error(Contract, #32)")).toBe(CONTRACT_ERRORS[32]);
    expect(parseContractError("Error(Contract, #33)")).toBe(
      "You cannot donate or subscribe to yourself.",
    );
    expect(parseContractError("Error(Contract, #34)")).toBe(CONTRACT_ERRORS[34]);
  });

  it("separates ChargeError from DonationError on overlapping codes (#659)", () => {
    // Codes 1 and 2 belong to ChargeError, not DonationError
    expect(CONTRACT_ERRORS[1]).toBeUndefined();
    expect(CONTRACT_ERRORS[2]).toBeUndefined();
    expect(parseContractError("Error(Contract, #1)", "donation")).toBeNull();
    expect(parseContractError("Error(Contract, #1)", "charge")).toBe(
      CHARGE_ERRORS[1],
    );
    expect(parseContractError("Error(Contract, #2)", "charge")).toBe(
      CHARGE_ERRORS[2],
    );

    // Code 3 is NotInitialized in DonationError, but TokenNotAllowed in ChargeError
    expect(parseContractError("Error(Contract, #3)", "donation")).toBe(
      "Contract is not initialized.",
    );
    expect(parseContractError("Error(Contract, #3)", "charge")).toBe(
      "This token is no longer in the allowlist.",
    );

    // Code 4 is AlreadyInitialized in DonationError, but AmountOutOfBounds in ChargeError
    expect(parseContractError("Error(Contract, #4)", "donation")).toBe(
      "Contract is already initialized.",
    );
    expect(parseContractError("Error(Contract, #4)", "charge")).toBe(
      "Subscription amount is outside the current donation limits.",
    );
  });

  it.each([
    [18, "Username cannot be empty."],
    [19, "Username exceeds maximum length."],
    [20, "Username contains invalid characters."],
    [21, "Username is already taken."],
    [22, "This admin action is not supported by the registry contract."],
    [23, "Admin proposal has been cancelled."],
    [24, "Admin proposal has expired."],
    [25, "Address is already an admin."],
    [26, "Admin not found."],
  ])("maps registry code %i to its username or proposal message", (code, message) => {
    expect(parseContractError(`Error(Contract, #${code})`, "registry")).toBe(message);
  });

  it.each([
    ["donation", CONTRACT_ERRORS, Array.from({ length: 34 }, (_, i) => i + 3).filter((code) => code !== 9)],
    ["registry", REGISTRY_ERRORS, Array.from({ length: 31 }, (_, i) => i + 1)],
  ] as const)("resolves every %s contract code", (domain, table, codes) => {
    expect(Object.keys(table).map(Number)).toEqual(codes);
    for (const code of codes) {
      expect(parseContractError(`Error(Contract, #${code})`, domain)).toBe(table[code]);
    }
  });

  it("uses the originating registry error before the donation contract propagates it", () => {
    const donationError = contractErrorEvent(donationId, 21);
    expect(parseContractError(undefined, "donation", [
      contractErrorEvent(registryId, 21),
      donationError,
    ])).toBe("Username is already taken.");
    expect(parseContractError(undefined, "donation", [donationError])).toBe(
      "Admin has already approved this proposal.",
    );
  });

  it("maps known text patterns when no error code is present", () => {
    expect(
      parseContractError(new Error("insufficient balance in account")),
    ).toMatch(/Insufficient balance/i);
    expect(
      parseContractError(new Error("insufficient allowance for spender")),
    ).toMatch(/Insufficient allowance/i);
    expect(
      parseContractError(new Error("contract is currently paused")),
    ).toMatch(/contract is currently paused/i);
    expect(
      parseContractError(new Error("token is not in the allowlist")),
    ).toMatch(/not accepted for donations/i);
  });

  it("returns null for unparseable errors", () => {
    expect(parseContractError(null)).toBeNull();
    expect(parseContractError(undefined)).toBeNull();
    expect(
      parseContractError(new Error("unrecognized internal server fault")),
    ).toBeNull();
  });
});

describe("sendDonation contract failures", () => {
  it.each([
    ["registry", registryId, 5, "Invalid amount."],
    ["registry", registryId, 15, "Caller is not authorized to perform this action."],
    ["donation", donationId, 5, "Contract is currently paused."],
    ["donation", donationId, 15, "Invalid donation or subscription amount."],
  ] as const)("maps %s error (%s, #%i) during simulation", async (_domain, contractId, code, message) => {
    const donorAddress = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 1));
    vi.spyOn(rpc.Server.prototype, "getAccount").mockResolvedValue(new Account(donorAddress, "0"));
    vi.spyOn(rpc.Server.prototype, "simulateTransaction").mockResolvedValue({
      _parsed: true,
      id: "simulation",
      latestLedger: 1,
      error: `HostError: Error(Contract, #${code})`,
      events: [contractErrorEvent(contractId, code)],
    });

    await expect(sendDonation({
      donorAddress,
      creatorAddress: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2)),
      amount: "1",
      memo: "",
    })).rejects.toMatchObject({ type: "simulation", message });
  });
});
