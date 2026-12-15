import express from "express";
import { serve_fixture } from "@fracto/sdk/testing/ServiceFixture.js";

if (process.argv.includes("--serve-fixture")) {
  await serve_fixture(express(), express, {
    async delayed() {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return { complete: true };
    },
  });
}
