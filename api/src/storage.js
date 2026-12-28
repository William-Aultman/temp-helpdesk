import {
  TableClient,
  TableServiceClient,
  AzureSASCredential,
} from "@azure/data-tables";
import { BlobServiceClient, ContainerClient } from "@azure/storage-blob";
import { PK } from "./model.js";

export function makeStorage(env) {
  const tableName = env.HELPDESK_TABLE || "Helpdesk";
  const containerName = env.HELPDESK_CONTAINER || "helpdesk-files";
  let table, container, service;
  if (env.HELPDESK_STORAGE_CONNECTION_STRING) {
    const connection = env.HELPDESK_STORAGE_CONNECTION_STRING;
    const local =
      connection === "UseDevelopmentStorage=true" ||
      (/^DefaultEndpointsProtocol=http;AccountName=helpdeskdev;/.test(
        connection,
      ) &&
        ["BlobEndpoint", "QueueEndpoint", "TableEndpoint"].every((k) =>
          connection.includes(k + "=http://127.0.0.1:"),
        ));
    const options = local ? { allowInsecureConnection: true } : {};
    table = TableClient.fromConnectionString(connection, tableName, options);
    container = BlobServiceClient.fromConnectionString(
      env.HELPDESK_STORAGE_CONNECTION_STRING,
    ).getContainerClient(containerName);
    service = TableServiceClient.fromConnectionString(connection, options);
  } else {
    if (
      !env.TABLE_ENDPOINT ||
      !env.TABLE_SAS ||
      !env.BLOB_CONTAINER_URL ||
      !env.BLOB_SAS
    )
      throw new Error("Storage settings are missing");
    table = new TableClient(
      env.TABLE_ENDPOINT,
      tableName,
      new AzureSASCredential(env.TABLE_SAS.replace(/^\?/, "")),
    );
    container = new ContainerClient(
      env.BLOB_CONTAINER_URL + "?" + env.BLOB_SAS.replace(/^\?/, ""),
    );
  }
  return {
    async setup() {
      if (!service)
        throw new Error(
          "Use a provisioned table and container when using SAS.",
        );
      await service.createTable(tableName);
      await container.createIfNotExists();
    },
    async get(key) {
      try {
        return await table.getEntity(PK, key);
      } catch (e) {
        if (e.statusCode === 404) return null;
        throw e;
      }
    },
    async list(filter) {
      const all = [];
      for await (const entry of table.listEntities({
        queryOptions: { filter: "PartitionKey eq '" + PK + "' and " + filter },
      }))
        all.push(entry);
      return all;
    },
    async tx(actions) {
      await table.submitTransaction(actions);
    },
    async putBlob(name, bytes) {
      // Immutable content-addressed path. Retrying a message writes the same bytes.
      await container
        .getBlockBlobClient(name)
        .uploadData(bytes, {
          blobHTTPHeaders: { blobContentType: "application/octet-stream" },
          conditions: { ifNoneMatch: "*" },
        })
        .catch((e) => {
          if (e.statusCode !== 409 && e.statusCode !== 412) throw e;
        });
    },
    async getBlob(name) {
      return container.getBlobClient(name).downloadToBuffer();
    },
  };
}
export const add = (row) => ["create", row];
export const replace = (row, etag) => ["update", row, "Replace", { etag }];
