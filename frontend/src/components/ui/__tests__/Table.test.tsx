import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Table } from "../Table";

describe("Table", () => {
  it("renders headers, rows, and custom row classes", () => {
    const rows = [
      { id: "1", subject: "RFQ-100", label: "VALID" },
      { id: "2", subject: "Promo", label: "SPAM" },
    ];

    render(
      <Table
        caption="Test table"
        data={rows}
        rowKey={(r) => r.id}
        rowClassName={(r) => (r.label === "VALID" ? "bg-green-700 text-white" : "bg-red-700 text-white")}
        columns={[
          { key: "subject", header: "Subject", cell: (r) => r.subject },
          { key: "label", header: "Label", cell: (r) => r.label },
        ]}
      />,
    );

    expect(screen.getByText("RFQ-100")).toBeInTheDocument();
    expect(screen.getByText("Promo")).toBeInTheDocument();
    const firstRow = screen.getByText("RFQ-100").closest("tr");
    expect(firstRow).toHaveClass("bg-green-700", "text-white");
  });
});
