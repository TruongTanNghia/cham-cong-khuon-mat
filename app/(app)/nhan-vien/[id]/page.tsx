import EmployeeDetailView from "@/components/employees/EmployeeDetailView";

export const metadata = { title: "Hồ sơ nhân viên" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmployeeDetailView id={id} />;
}
