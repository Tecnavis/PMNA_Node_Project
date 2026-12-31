// @ts-nocheck
import { Fragment, useEffect, useRef, useState } from 'react';
import { useUrlParam } from '../../../utils/urlSearch';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import axios from 'axios';
import { DataTable } from 'mantine-datatable';
import Swal from 'sweetalert2'
import { IRootState } from '../../../store';
import Dropdown from '../../../components/Dropdown';
import IconShoppingBag from '../../../components/Icon/IconShoppingBag';
import IconTag from '../../../components/Icon/IconTag';
import IconCreditCard from '../../../components/Icon/IconCreditCard';
import { Booking } from '../../Bookings/Bookings';
import IconPhone from '../../../components/Icon/IconPhone';
import IconEye from '../../../components/Icon/IconEye';
import { MONTHS, YEARS_FOR_FILTER } from '../constant'
import { axiosInstance, BASE_URL } from '../../../config/axiosConfig';
import { Company } from '../../Bookings/BookingAdd';
import IconPrinter from '../../../components/Icon/IconPrinter';
import { createStyles, Table } from '@mantine/core';
import { handlePrint } from '../../../utils/PrintInvoice';
import { CLOUD_IMAGE, NON_COMPLETED_STATUS } from '../../../constants/status';
import { ROLES } from '../../../constants/roles';
import { Dialog, Transition } from '@headlessui/react';
import { dateFormate } from '../../../utils/dateUtils';
import { IconFileSpreadsheet } from '@tabler/icons-react';
import * as XLSX from 'xlsx';

const backendUrl = import.meta.env.VITE_BACKEND_URL;

interface FilterData {
    totalCollectedAmount: number,
    overallAmount: number,
    balanceAmountToCollect: number
}

const CompanyReport = () => {

    const [company, setCompany] = useState<Company | null>(null);
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [selectedMonth, setSelectedMonth] = useState<string>(new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date()));
    const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
    const [filterData, setFilterData] = useState<FilterData>({
        totalCollectedAmount: 0,
        overallAmount: 0,
        balanceAmountToCollect: 0
    })
    const now = new Date();
    const year = now.getFullYear();
    const monthIndex = now.getMonth(); // 0-indexed
    const month = String(monthIndex + 1).padStart(2, '0'); // convert to 01–12
    
    const lastDay = new Date(year, monthIndex + 1, 0).getDate(); // Get actual last day
    const paddedLastDay = String(lastDay).padStart(2, '0');
    
    const [startDate, setStartDate] = useState<string>(`${year}-${month}-01`);
    const [endingDate, setEndingDate] = useState<string>(`${year}-${month}-${paddedLastDay}`);
    

    const [loadingStates, setLoadingStates] = useState<Record<string, boolean>>({});
    const [initialRecords, setInitialRecords] = useState(bookings);
    const [inputValues, setInputValues] = useState<Record<string, number>>({});
    const [invoiceValues, setInvoiceValues] = useState<Record<string, number>>({});
    const [totalBalance, setTotalBalance] = useState<string, number>(0);
    const [search, setSearch] = useState('');
    // opened from the header search: ?search=FILE-NUMBER
    useUrlParam('search', setSearch);
    // Quick filters: amount received from company, and missing invoice number
    const [paidFilter, setPaidFilter] = useState<'all' | 'zero' | 'partial' | 'received'>('all');
    const [invoiceMissing, setInvoiceMissing] = useState(false);
    const [allDates, setAllDates] = useState(false); // ignore the month: show older pending bookings too
    useUrlParam('allDates', (v) => setAllDates(v === '1' || v === 'true'));
    const [bulkInvoice, setBulkInvoice] = useState('');
    const [bulkSaving, setBulkSaving] = useState(false);
    const [selectedBookings, setSelectedBookings] = useState<Map>(new Map());
    const [modal2, setModal2] = useState(false);
    const [totalSelectedBalance, setTotalSelectedBalance] = useState<string>('0.00');
    const [balanceForApplay, setBalanceForApplay] = useState<string | null>(null);

    //Pagination states 
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [totalRecords, setTotalRecords] = useState(0);
    const [isLoading, setIsLoading] = useState(false);

    const { id } = useParams();
    const navigate = useNavigate();
    const role = localStorage.getItem('role');
    const isRtl = useSelector((state: IRootState) => state.themeConfig.rtlClass) === 'rtl' ? true : false;

    const printRef = useRef<HTMLDivElement>(null);
     const [excelModalOpen, setExcelModalOpen] = useState(false);
   const [excelOptions, setExcelOptions] = useState({
    siNumber: true,
    fileNumber: true,
    date: true,
    driver: true,
    vehicleNumber: true,
    distance: true,
    serviceType: true,
    totalAmount: true,
    receivedAmountCompany: true,
    invoiceNumber: true,
    // Add more fields as needed
  });
  // Define all possible Excel export options
 const excelExportFields = [
    { id: 'siNumber', label: 'SI Number' },
    { id: 'fileNumber', label: 'File Number' },
    { id: 'date', label: 'Date' },
    { id: 'driver', label: 'Driver' },
    { id: 'vehicleNumber', label: 'Vehicle Number' },
    { id: 'distance', label: 'Distance' },
    { id: 'serviceType', label: 'Service Type' },
    { id: 'totalAmount', label: 'Total Amount' },
    { id: 'receivedAmountCompany', label: 'Received Amount (Company)' },
    { id: 'invoiceNumber', label: 'Invoice Number' },
    // Add more fields as needed
  ];
    // checking the token
    const gettingToken = () => {
        const token = localStorage.getItem('token');
        if (token) {
            axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
        } else {
            navigate('/auth/boxed-signin');
        }
    };

    //distribute the received balance amount
    const distributeReceivedAmount = async () => {
        try {
            const bookingIds = []
            selectedBookings.forEach((booking) => {
                if (!booking) return;
                bookingIds.push(booking._id)
            })
            const res = await axios.patch(`${BASE_URL}/booking/distribute-amount`, {
                receivedAmount: balanceForApplay,
                driverId: id,
                bookingIds,
                workType : 'PaymentWork'
            })
            fetchBookings();
            setSelectedBookings(new Map());
            setModal2(false)
            setBalanceForApplay('')
        } catch (error) {
            console.log(error.message, 'error in distribute received amount')
        }
    }

    const useStyles = createStyles((theme) => ({
        disabledRow: {
            opacity: 0.5,
            pointerEvents: 'none',
            cursor: 'not-allowed',
            backgroundColor: theme?.colors?.gray[1],
            // Optional: Change text color
            color: theme?.colors?.gray[5],
            '&:hover': {
                background: theme?.colors?.gray[1],
            },
        },
    }));
    const { classes } = useStyles();

    // getting provder 
    const getCompany = async () => {
        try {
            const response = await axiosInstance.get(`${backendUrl}/company/${id}`);
            setCompany(response.data);
        } catch (error) {
            console.error("API Error: ", error);
        }
    };
    //Fetch booking related companyID
    const fetchBookings = async () => {
        if (!id) return;
        setIsLoading(true);
        const forCompanyReport = true
        try {
            const response = await axiosInstance.get(`${backendUrl}/booking`, {
                params: {
                    companyId: id,
                    ...(!allDates && { startDate, endingDate }),
                    search,
                    page,
                    limit: pageSize,
                    forCompanyReport,
                    status: NON_COMPLETED_STATUS,
                    ...(paidFilter !== 'all' && { companyPaid: paidFilter }),
                    ...(invoiceMissing && { invoiceMissing: true })
                }
            });
            const data = { ...response.data, bookings: (response.data.bookings || []).filter(matchesQuickFilter) };
            const totalBalanceCalculated = (data.bookings || []).reduce(
                (total, booking) => total + (booking.totalAmount - booking.receivedAmountByCompany),
                0
            );

            setTotalBalance(totalBalanceCalculated);
            setBookings(data.bookings);
            setTotalRecords(data.total);
            setFilterData({
                balanceAmountToCollect: data.financials.balanceAmountToCollect,
                overallAmount: data.financials.overallAmount,
                totalCollectedAmount: data.financials.totalCollectedAmount
            });
        } catch (error) {
            console.error("Error fetching bookings:", error);
        } finally {
            setIsLoading(false);
        }
    }

    // Same rule as the server filter, so the page is right even before the server is updated
    function matchesQuickFilter(b: Booking) {
        const received = Number(b.receivedAmountByCompany) || 0;
        if (paidFilter === 'zero' && received !== 0) return false;
        if (paidFilter === 'received' && received <= 0) return false;
        if (paidFilter === 'partial' && !(received > 0 && received < (Number(b.totalAmount) || 0))) return false;
        if (invoiceMissing && String(b.invoiceNumber || '').trim() !== '') return false;
        return true;
    }

    // Save one invoice number on every selected (not approved) booking
    const applyBulkInvoice = async () => {
        const invoiceNumber = bulkInvoice.trim();
        const targets = Array.from(selectedBookings.values()).filter((b: Booking) => b && !b.approve);
        if (!invoiceNumber) {
            Swal.fire({ icon: 'warning', title: 'Invoice number is not filled', toast: true, position: 'top', showConfirmButton: false, timer: 3000 });
            return;
        }
        if (targets.length === 0) {
            Swal.fire({ icon: 'warning', title: 'Please select any booking', toast: true, position: 'top', showConfirmButton: false, timer: 3000 });
            return;
        }
        const ok = await Swal.fire({
            title: 'Set invoice number?',
            text: `Invoice number "${invoiceNumber}" will be saved on ${targets.length} booking(s).`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Yes, save',
        });
        if (!ok.isConfirmed) return;
        setBulkSaving(true);
        let failed = 0;
        for (let i = 0; i < targets.length; i += 10) {
            const results = await Promise.allSettled(
                targets.slice(i, i + 10).map((b: Booking) => axios.put(`${BASE_URL}/booking/${b._id}`, { invoiceNumber }))
            );
            failed += results.filter((r) => r.status === 'rejected').length;
        }
        setBulkSaving(false);
        setBulkInvoice('');
        setSelectedBookings(new Map());
        fetchBookings();
        if (failed) Swal.fire('Partly done', `${targets.length - failed} saved, ${failed} failed. Please try the failed ones again.`, 'warning');
        else Swal.fire('Invoice!', `Invoice number saved on ${targets.length} booking(s).`, 'success');
    };

    const selectableBookings = () => (bookings || []).filter((b: Booking) => !b.approve);

    const openApplyAmount = () => {
        if (selectedBookings.size === 0) {
            Swal.fire({ icon: 'warning', title: 'Please select any booking', toast: true, position: 'top', showConfirmButton: false, timer: 3000 });
            return;
        }
        setModal2(true);
    };

    // ---- Part-paid: mark the remaining balance as received ----
    const isPartPaid = (b: Booking) => {
        const r = Number(b.receivedAmountByCompany) || 0;
        const t = Number(b.totalAmount) || 0;
        return r > 0 && r < t;
    };
    // same people who may type the received amount; approved rows only by admins
    const canMarkPaid = (b: Booking) =>
        isPartPaid(b) && [ROLES.ADMIN, ROLES.SECONDARY_ADMIN, ROLES.VERIFIER].includes(role) && (!b.approve || [ROLES.ADMIN, ROLES.SECONDARY_ADMIN].includes(role));

    const markBalancePaid = async (list: Booking[]) => {
        const targets = list.filter(canMarkPaid);
        if (!targets.length) {
            Swal.fire({ icon: 'info', title: 'No part-paid bookings selected', toast: true, position: 'top', showConfirmButton: false, timer: 3000 });
            return;
        }
        const balance = targets.reduce((t, b) => t + ((Number(b.totalAmount) || 0) - (Number(b.receivedAmountByCompany) || 0)), 0);
        const ok = await Swal.fire({
            title: 'Mark balance as paid?',
            html: targets.length === 1
                ? `<b>${targets[0].fileNumber || ''}</b><br/>Received will be set to the full payable amount ₹${(Number(targets[0].totalAmount) || 0).toLocaleString('en-IN')} (balance ₹${balance.toLocaleString('en-IN')}).`
                : `${targets.length} part-paid bookings.<br/>Received will be set to the full payable amount on each (total balance ₹${balance.toLocaleString('en-IN')}).`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Yes, mark paid',
        });
        if (!ok.isConfirmed) return;
        setBulkSaving(true);
        let failed = 0;
        for (let i = 0; i < targets.length; i += 10) {
            const results = await Promise.allSettled(
                targets.slice(i, i + 10).map((b) =>
                    axios.patch(`${BASE_URL}/booking/settle-amount-company/${b._id}`, { receivedAmountByCompany: Number(b.totalAmount) || 0 }, { headers: { 'Content-Type': 'application/json' } })
                )
            );
            failed += results.filter((r) => r.status === 'rejected').length;
        }
        setBulkSaving(false);
        setSelectedBookings(new Map());
        fetchBookings();
        if (failed) Swal.fire('Partly done', `${targets.length - failed} marked paid, ${failed} failed. Please try the failed ones again.`, 'warning');
        else Swal.fire('Done', `${targets.length} booking(s) marked as fully paid.`, 'success');
    };

    const updateInputValues = (bookingId: string, value: number) => {
        setInputValues((prev) => ({
            ...prev,
            [bookingId]: value,
        }));
    };

    const updateIvoiceValues = (bookingId: string, value: number) => {
        console.log("reaced", value)
        setInvoiceValues((prev) => ({
            ...prev,
            [bookingId]: value,
        }));
    };

    const handleApproveClick = async (record: Booking) => {
    // Directly show confirmation dialog without balance check
    const result = await Swal.fire({
        title: 'Are you sure?',
        text: 'Do you want to approve this booking?',
        icon: 'question',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Yes, approve it!',
        cancelButtonText: 'Cancel'
    });

    if (result.isConfirmed) {
        try {
            // Send PATCH request to update approval status
            await axiosInstance.patch(
                `${BASE_URL}/booking/update-approve/${record._id}`,
                { approve: true }
            );
            
            // Refresh bookings and show success message
            fetchBookings();
            Swal.fire('Approved!', 'The booking has been approved.', 'success');
        } catch (error) {
            console.error('Error approving booking:', error);
            Swal.fire('Error!', 'Failed to approve the booking.', 'error');
        }
    }
};

    const calculateTotalBalance = () => {
        return bookings?.reduce((totalBalance, booking) => {
            const { receivedAmountByCompany = 0, totalAmount = 0 } = booking;

            if (receivedAmountByCompany >= totalAmount) {
                return totalBalance ;
            }

            const balance = totalAmount - receivedAmountByCompany;

            return totalBalance + balance;
        }, 0);  // Initial value for totalBalance is 0
    };

    const handleSelectAll = () => {
        const rows = selectableBookings();
        if (rows.length > 0 && selectedBookings.size === rows.length) {
            // Deselect all
            setSelectedBookings(new Map());
        } else {
            // Select all rows on this page that are not approved yet
            setSelectedBookings(new Map(rows.map((booking) => [booking._id, booking])));
        }
    };

    //Handle navigation for invoice
    const handleGenerateInvoices = () => {
        // Collect selected bookings
        const selected = bookings.filter((booking) => selectedBookings.has(booking._id));
        // Navigate to the invoice generation page or handle the invoice generation here
        if (selected.length > 0) {
            navigate('/showroom-cashcollection/selectiveInvoice', { state: { bookings: selected, role: "company" } });
        } else {
            Swal.fire({
                icon: 'warning',
                title: 'Please select any booking',
                toast: true,
                position: 'top',
                showConfirmButton: false,
                timer: 3000,
                padding: '10px 20px',
            })
        }
    };
// Function to handle checkbox changes
 const handleExcelOptionChange = (fieldId) => {
    setExcelOptions(prev => ({
      ...prev,
      [fieldId]: !prev[fieldId]
    }));
  };

  // Function to generate Excel file
  const generateExcel = () => {
    // Filter bookings based on selected options
    const dataToExport = bookings.map((booking, index) => {
      const row = {};
      
      // Add SI Number (serial number)
      if (excelOptions.siNumber) row['SI Number'] = index + 1;
      
      if (excelOptions.fileNumber) row['File Number'] = booking.fileNumber || '';
      if (excelOptions.date) row['Date'] = booking.createdAt || '';
      
      // Add the new fields
      if (excelOptions.driver) row['Driver'] = booking.driver?.name || booking.driver || '';
      if (excelOptions.vehicleNumber) row['Vehicle Number'] = booking.vehicleNumber || booking.vehicle || '';
      if (excelOptions.distance) row['Distance'] = booking.totalDistence || booking.totalDistence || 0;
      if (excelOptions.serviceType) row['Service Type'] = booking.serviceType?.serviceName || '';
      
      if (excelOptions.totalAmount) row['Total Amount'] = booking.totalAmount || 0;
      if (excelOptions.receivedAmountCompany) row['Received Amount (Company)'] = booking.receivedAmountByCompany || 0;
      if (excelOptions.invoiceNumber) row['Invoice Number'] = booking.invoiceNumber || '';
      
      return row;
    });

    // Create worksheet
    const ws = XLSX.utils.json_to_sheet(dataToExport);
    
    // Create workbook
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Bookings');
    
    // Generate Excel file
    const fileName = `Company_Report_${company?.name || 'Unknown'}_${selectedMonth}_${selectedYear}.xlsx`;
    XLSX.writeFile(wb, fileName);
    
    // Close modal
    setExcelModalOpen(false);
  };
    const totalProfit = (): number => {
        // Initialize total profit
        let totalProfitAmount = 0;
    
        // Loop through each booking and calculate actual profit or loss
        bookings.forEach((booking) => {
            const {
                receivedAmountByCompany = 0,
                totalAmount = 0,
                driverSalary = 0,
            } = booking;
    
            // Calculate profit or loss
            const isProfit = receivedAmountByCompany > totalAmount; // Determine if it's a profit or loss
            const profit = totalAmount - receivedAmountByCompany; // Basic profit/loss calculation
    
            // Calculate the actual profit considering driver salary
            if (isProfit) {
                const actualProfit = Math.abs(profit) - driverSalary;
                totalProfitAmount += actualProfit; // Add actual profit
            } else {
                const actualProfit = profit + driverSalary;
                totalProfitAmount -= actualProfit; // Subtract actual loss
            }
        });
    
        // Return the total actual profit amount (positive or negative)
        return totalProfitAmount;
    };
    

    const calculateBookingProfitOrLoss = (
        booking: Booking,
        type: 'overall' | 'actual' = 'overall'
    ): string => {
        const {
            receivedAmountByCompany = 0,
            totalAmount = 0,
            driverSalary = 0,
        } = booking;

        if (receivedAmountByCompany === 0) {
            return <span>No Profit/Loss</span>;
        }

        const isProfit = receivedAmountByCompany > totalAmount ? true : false
        const profit = totalAmount - receivedAmountByCompany;

        if (isProfit && type === 'overall') {
            return <span className='text-green-500'>Gain: ₹{Math.abs(profit)}</span>;
        } else if (!isProfit && type === 'overall') {
            if (profit === 0) {
                return <span className="text-gray-500">No Profit and No Gain</span>;
            } else {
                return (
                    <span className='text-red-500'>
                        Loss: ₹{Math.abs(profit)}
                    </span>
                );
            }
        } else {
            if (isProfit) {
                const profitAmount = Math.abs(profit)
                const actualProfit = profitAmount - driverSalary
                return <span
                    className={`${actualProfit > 0
                        ? 'text-green-500'
                        : actualProfit < 0
                            ? 'text-red-500'
                            : 'text-gray-500'
                        }`}
                >
                    {actualProfit > 0
                        ? 'Gain'
                        : actualProfit < 0
                            ? 'Loss'
                            : 'No Profit/Loss'}: ₹{Math.abs(actualProfit)}
                </span>;
            } else {
                const actualProfit = profit + driverSalary
                return <span className='text-red-500'>Loss: ₹{Math.abs(actualProfit)}</span>;
            }
        }

    };

    const cols = [
        {
            accessor: '_id',
            title: '#',
            className: 'text-center',
            headerClassName: 'text-center',
            render: (_: Booking, index: number) => _._id === "total" ? "" : index + 1
        },
        {
            accessor: 'selectall',
            title: (
                <label className="flex items-center mt-2">
                    <input
                        type="checkbox"
                        name="selectAll"
                        className="mr-2"
                        checked={selectableBookings().length > 0 && selectedBookings.size === selectableBookings().length}
                        onChange={handleSelectAll}
                    />
                    <span>Select All</span>
                </label>
            ),
            render: (record: Booking) =>
                record._id !== 'total' ? <input
                    type="checkbox"
                    disabled={record.approve}
                    checked={selectedBookings.has(record._id)}
                    onChange={() => {
                        if (record.approve) return; // Prevent state update if disabled
                        setSelectedBookings((prevSelected) => {
                            const updatedSelection = new Map(prevSelected);
                            if (updatedSelection.has(record._id)) {
                                updatedSelection.delete(record._id);
                            } else {
                                updatedSelection.set(record._id, record);
                            }
                            return updatedSelection;
                        });
                    }}
                /> : null
        },
        {
            accessor: 'createdAt',
            title: 'Date',
            render: (record: Booking) => record.createdAt
                ? new Date(record.createdAt).toLocaleDateString('en-GB')
                : ""
        },
        {
            accessor: 'fileNumber',
            title: 'File Number',
            className: 'text-center',
            headerClassName: 'text-center',
        },
        {
            accessor: 'customerVehicleNumber',
            title: 'Customer Vehicle Number',
            className: 'text-center',
            headerClassName: 'text-center',
            render: (record: Booking) => <div className='flex justify-center'>{record.customerVehicleNumber}</div>
        },
        {
            accessor: 'totalAmount',
            title: 'Payable Amount By Company',
            render: (record: Booking) => <div className='flex justify-center'>{record.id === 'total' ? '' : record.totalAmount || 0.00}</div>
        },
        // -----------------------------------
        {
            accessor: 'receivedAmountByCompany',
            title: 'Amount Received From The Company',
            render: (booking: Booking) => {
                if (booking._id === 'total') {
                    return <span className=' font-semibold text-lg w-full flex justify-center text-center'>Total</span>
                } else {
                    return (<>
                        {
                            [ROLES.ADMIN, ROLES.SECONDARY_ADMIN, ROLES.VERIFIER].includes(role) ? <>
                                <input
                                    type="text"
 value={inputValues[booking._id] ?? booking.receivedAmountByCompany ?? 0}                                    onChange={(e) => updateInputValues(booking._id, +e.target.value)}
                                   onChange={(e) => updateInputValues(booking._id, Number(e.target.value))}
                            className="border border-gray-300 rounded px-2 py-1 w-24 mr-2"
                            disabled={booking.approve}
                            min="0"
                            step="0.01"
                        />
                                <button
                                    onClick={() => handleUpdateAmount(booking._id)}
                                    disabled={booking.approve || loadingStates[booking._id]}
                                    className={`
                                px-3 py-1 rounded text-white
                                ${loadingStates[booking._id] ? 'bg-gray-400' : 
                                    calculateBalance(
                                        booking.totalAmount || 0,
                                        inputValues[booking._id] || booking.receivedAmountByCompany || 0,
                                        booking.receivedUser
                                    ) === 0 ? 'bg-green-500' : 'bg-red-500'
                                }
                                ${booking.approve ? 'cursor-not-allowed' : 'cursor-pointer'}
                            `}
                        >
                            {loadingStates[booking._id] ? '...' : 'Ok'}
                        </button>
                            </> :                     <span>{booking.receivedAmountByCompany || 0}</span>

                        }
                    </>)
                }
            }
        },
        {
            accessor: 'balance',
            title: 'Balance',
            render: (booking: Booking) => {
                if (booking._id === 'total') {
                    return (
                        <span className="font-semibold text-lg text-primary ">
                            {calculateTotalBalance()}
                        </span>
                    );
                }
                return (
                    <div className="flex items-center gap-2">
                        <span className="text-red-500">{(Number(booking.totalAmount) || 0) - (Number(booking.receivedAmountByCompany) || 0)}</span>
                        {canMarkPaid(booking) && (
                            <button
                                type="button"
                                className="btn btn-sm btn-outline-success whitespace-nowrap px-2 py-1 text-xs"
                                disabled={bulkSaving}
                                onClick={() => markBalancePaid([booking])}
                                title="Set received to the full payable amount"
                            >
                                Mark paid
                            </button>
                        )}
                    </div>
                );
            },
        },
        {
            accessor: 'balance',
            title: 'Invoice Number',
            render: (booking: Booking) => {
                return booking._id !== 'total' && (
                    <div className='flex items-center justify-center gap-1'>
                        {
                            [ROLES.ADMIN, ROLES.SECONDARY_ADMIN, ROLES.VERIFIER, ROLES.accountant, ROLES.Manager].includes(role) ? <>
                                <input
                                    type="text"
                                    value={invoiceValues[booking._id] || ''}
                                    onChange={(e) => updateIvoiceValues(booking._id, e.target.value)}
                                    style={{
                                        border: '1px solid #d1d5db',
                                        borderRadius: '0.25rem',
                                        padding: '0.25rem 0.5rem',
                                        marginRight: '0.5rem',
                                    }}
                                    disabled={booking.approve}
                                    min="0"
                                />
                                <button
                                    style={{
                                        color: 'white',
                                        border: 'none',
                                        borderRadius: '0.25rem',
                                        padding: '0.3rem',
                                        cursor: 'pointer',
                                    }}
                                    className='bg-green-500'
                                    onClick={() => handleUpdateInvoiceNumber(booking._id)}
                                >
                                    {loadingStates[booking._id] ? 'Loading...' : 'Add'}
                                </button>
                            </>
                                : <input type="text" className="text-center" value={invoiceValues[booking._id] || ''} readOnly />
                        }
                    </div>
                );
            },
        },
  {
    accessor: 'approve',
    title: 'Approve',
    className: 'text-center',
    headerClassName: 'text-center',
    render: (record: Booking) => {
        if (record._id === 'total') {
            return "";
        } else {
            return (
                <button
                    onClick={() => handleApproveClick(record)}
                    disabled={record.approve}
                    className={`
                        ${record.approve 
                            ? 'bg-green-200 text-green-700 hover:bg-green-300' 
                            : 'bg-red-200 text-red-500 hover:bg-red-300'
                        }
                        ${record.approve ? 'cursor-not-allowed' : 'cursor-pointer'}
                        px-4 py-2 rounded-md font-medium transition-colors duration-200
                    `}
                >
                    {record.approve ? 'Approved' : 'Approve'}
                </button>
            );
        }
    }
},
        {
            accessor: 'viewmore',
            title: 'View More',
            render: (record: Booking) =>
                record._id !== 'total' ?
                    <div className='flex justify-center' onClick={() => navigate(`/openbooking/${record._id}`)}> <IconEye /></div>
                    :
                    null
        },
        {
            accessor: 'viewmore',
            title: 'Profit and Loss',
            render: (record: Booking) =>
                record._id !== 'total' && <> {calculateBookingProfitOrLoss(record, 'overall')}</>
        },
        {
            accessor: 'viewmore',
            title: 'Actual Profit (After Deduct DriverSalary)',
            width: 250,
            render: (record: Booking) =>
                record._id !== 'total' && <> {calculateBookingProfitOrLoss(record, 'actual')}</>
        }
    ];

    const handleMonth = (month: string) => {
        setSelectedMonth(month);
        updateDateRange(month, selectedYear);
    };

    const handleYear = (year: number) => {
        setSelectedYear(year);
        updateDateRange(selectedMonth, year);
    };

    const updateDateRange = (month: string = '1', year: number) => {
        if (month === 'All Months') {
            const today = new Date();
            const twoYearsAgo = new Date(today.getFullYear() - 2, 0, 1); // Jan 1st, two years ago
    
            setStartDate(twoYearsAgo.toISOString().slice(0, 10)); // YYYY-MM-DD
            setEndingDate(today.toISOString().slice(0, 10)); // today
        } else {
            const monthIndex = new Date(`${month} 1, ${year}`).getMonth(); // Convert to 0-index
    
            // Get the last day of the selected month using 0th day of the next month
            const lastDay = new Date(year, monthIndex + 1, 0).getDate(); // e.g., 29 for Feb (leap), 30, or 31
    
            const paddedMonth = String(monthIndex + 1).padStart(2, '0');
            const paddedLastDay = String(lastDay).padStart(2, '0');
    
            const start = `${year}-${paddedMonth}-01`;
            const end = `${year}-${paddedMonth}-${paddedLastDay}`;
    
            setStartDate(start);
            setEndingDate(end);
        }
    };    


    const calculateBalance = (amount: string | number, receivedAmountByCompany: string | number, receivedUser?: string) => {
        if (receivedUser === "Staff") {
            return 0;
        }
        const parsedAmount = Number(amount) || 0; // Convert to number safely
        const parsedReceivedAmount = Number(receivedAmountByCompany) || 0;
        const balance = parsedAmount - parsedReceivedAmount;
        console.log('balance',balance)
        return balance; // Always return a string
    };
// ---------------------------------------------
    const handleUpdateAmount = async (id: string) => {
        const receivedAmountByCompany = inputValues[id]

 if (!receivedAmountByCompany && receivedAmountByCompany !== 0) {
        return Swal.fire('Warning!', 'Please enter a valid amount', 'warning');
    }
        try {
                    setLoadingStates(prev => ({ ...prev, [id]: true }));

            const res = await axios.patch(`${BASE_URL}/booking/settle-amount-company/${id}`,  { 
                receivedAmountByCompany: Number(receivedAmountByCompany) 
            },  {
                headers: {
                    'Content-Type': 'application/json'
                }
            });
            console.log("Update response:", res.data);

            fetchBookings();
            Swal.fire('Balance!', 'The booking balance amount udated.', 'success');
         } catch (error) {
        console.error('Error updating balance amount:', error);
        Swal.fire('Error!', error.response?.data?.message || 'Failed to update balance amount', 'error');
    } finally {
        // Reset loading state
        setLoadingStates(prev => ({ ...prev, [id]: false }));
    }
}

    const handleUpdateInvoiceNumber = async (id: string) => {
        const invoiceNumber = invoiceValues[id]

        if (!invoiceNumber) return;

        try {
            const res = await axios.put(`${BASE_URL}/booking/${id}`, { invoiceNumber });
            fetchBookings();
            Swal.fire('Invoice!', 'Invoice number udated.', 'success');
        } catch (error) {
            console.error('Error updatebalnce amount:', error);
            Swal.fire('Error!', 'Failed to update Invoice number udated.', 'error');
        }
    }

    useEffect(() => {
        const updatedValues: Record<string, number> = {};
        bookings.forEach((booking) => {
            updatedValues[booking._id] = booking.receivedAmountByCompany;
        });

        setInputValues(updatedValues);

        const updatedValuesInvoice: Record<string, number> = {};
        bookings.forEach((booking) => {
            updatedValuesInvoice[booking._id] = booking.invoiceNumber || '';
        });
        setInvoiceValues(updatedValuesInvoice);

    }, [bookings]);

    useEffect(() => {
        getCompany();
        gettingToken();
    }, [])

    useEffect(() => {
        fetchBookings();
    }, [page, pageSize, id, startDate, endingDate, search, paidFilter, invoiceMissing, allDates]);

    useEffect(() => {
        setPage(1);
    }, [paidFilter, invoiceMissing, allDates]);

    useEffect(() => {
        setSelectedBookings(new Map());
    }, [page, pageSize, id, startDate, endingDate, search, paidFilter, invoiceMissing, allDates]);

    // Calculate the total selected bookings
    const calculateTotalSelectedBalance = () => {
        let totalBalances = 0;
        // Iterate over selected bookings (Map values)
        selectedBookings.forEach((booking) => {
            if (booking && booking.status === "Order Completed" && !booking.cashPending && booking.workType !== 'RSAWork') {
                console.log(booking.status, booking.cashPending, booking.workType)
                // If receivedUser is "Staff", amount should be 0
                const amountToUse = booking.totalAmount;
                const receivedAmount = booking.receivedAmountByCompany;
                const balance = amountToUse - receivedAmount;

                totalBalances += isNaN(balance) ? 0 : balance;
            };
        });

        setTotalSelectedBalance(totalBalances.toFixed(2));
    };

    useEffect(() => {
        if (selectedBookings.size > 0) {
            calculateTotalSelectedBalance();
        }
    }, [selectedBookings]);

    return (
        <div>
            <div className="pt-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-5 w-full">
                    {/* provder CashCollectionsReport Section */}
                    <div className="panel w-full">
                        <div className="flex items-center justify-between mb-5">
                            <h5 className="font-semibold text-lg dark:text-white-light">Cash Collection Report</h5>
                        </div>
                        <div className="mb-5">
                            <div className="flex flex-col justify-center items-center">
                                <img src={`${CLOUD_IMAGE}${company?.image}`} alt="img" className="w-24 h-24 rounded-full object-cover mb-5 border-2" />
                                <p className="font-semibold text-primary text-xl">{company?.name}</p>
                                <span className="whitespace-nowrap" dir="ltr">
                                    {company?.idNumber}
                                </span>
                            </div>
                            <ul className="mt-5 flex flex-row  m-auto  font-semibold text-white-dark items-center justify-center gap-5">
                                <li className="flex items-center gap-2">
                                    <IconPhone className='text-black' />
                                    <span dir="ltr">
                                        {company?.phone}
                                    </span>
                                </li>
                            </ul>
                        </div>
                    </div>

                    {/* Cash in Hand Section */}
                    <div className="panel w-full flex flex-col items-center justify-center">
                        <h5 className="font-semibold text-lg dark:text-white-light mb-3">Total Amount Held By The Company:</h5>
                        <p className="text-2xl font-bold text-primary">₹{company?.cashInHand || 0}</p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-1 gap-5 my-2 ">
                    <div className="panel">
                        <div className="mb-5 flex justify-between">
                            <h5 className="font-semibold text-lg dark:text-white-light">Filter Monthly Report</h5>
                            <div className='flex justify-end'>
                                <div className="inline-flex mb-5 mr-2">
                                    <button className="btn btn-outline-primary ltr:rounded-r-none rtl:rounded-l-none">{selectedMonth}</button>
                                    <div className="dropdown">
                                        <Dropdown
                                            placement={`${isRtl ? 'bottom-start' : 'bottom-end'}`}
                                            btnClassName="btn btn-outline-primary ltr:rounded-l-none rtl:rounded-r-none dropdown-toggle before:border-[5px] before:border-l-transparent before:border-r-transparent before:border-t-inherit before:border-b-0 before:inline-block hover:before:border-t-white-light h-full"
                                            button={<span className="sr-only">Filter by Month:</span>}
                                        >
                                            <ul className="!min-w-[170px]">
                                                {
                                                    MONTHS.map((month: string, index: number) => (
                                                        <li
                                                            key={index}
                                                        >
                                                            <button
                                                                onClick={() => handleMonth(month)}
                                                                type="button"
                                                            >
                                                                {month}
                                                            </button>
                                                        </li>
                                                    ))
                                                }
                                            </ul>
                                        </Dropdown>
                                    </div>
                                </div>
                                <div className="inline-flex mb-5 dropdown">
                                    <button className="btn btn-outline-primary ltr:rounded-r-none rtl:rounded-l-none">{selectedYear}</button>
                                    <Dropdown
                                        placement={`${isRtl ? 'bottom-start' : 'bottom-end'}`}
                                        btnClassName="btn btn-outline-primary ltr:rounded-l-none rtl:rounded-r-none dropdown-toggle before:border-[5px] before:border-l-transparent before:border-r-transparent before:border-t-inherit before:border-b-0 before:inline-block hover:before:border-t-white-light h-full"
                                        button={<span className="sr-only">All Years</span>}
                                    >
                                        <ul className="!min-w-[170px]">
                                            <li><button type="button">All Years</button></li>
                                            {
                                                YEARS_FOR_FILTER.map((year: number, index: number) => (
                                                    <li key={index}>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleYear(year)}
                                                        >
                                                            {year}
                                                        </button>
                                                    </li>
                                                ))
                                            }
                                        </ul>
                                    </Dropdown>
                                </div>
                            </div>
                        </div>
                        <div className="space-y-4" ref={printRef}>
                            <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                                <div className="flex items-center justify-between p-4 py-4">
                                    <div className="grid place-content-center w-9 h-9 rounded-md bg-secondary-light dark:bg-secondary text-secondary dark:text-secondary-light">
                                        <IconShoppingBag />
                                    </div>
                                    <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                                        <h6 className="text-white-dark text-base  dark:text-white-dark">
                                            Total Collected Amount in {selectedMonth}
                                            <span className="block text-base text-[#515365] dark:text-white-light">₹{filterData.totalCollectedAmount}</span>
                                        </h6>
                                    </div>
                                </div>
                            </div>
                            <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                                <div className="flex items-center justify-between p-4 py-4">
                                    <div className="grid place-content-center w-9 h-9 rounded-md bg-info-light dark:bg-info text-info dark:text-info-light">
                                        <IconTag />
                                    </div>
                                    <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                                        <h6 className="text-white-dark text-base dark:text-white-dark">
                                            Balance Amount To Collect in {selectedMonth}
                                            <span className="block text-base text-[#515365] dark:text-white-light">₹{calculateTotalBalance()}</span>
                                        </h6>
                                    </div>
                                </div>
                            </div>
                            {
                                (selectedMonth && selectedMonth !== 'All Months') && <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                                    <div className="flex items-center justify-between p-4 py-4">
                                        <div className="grid place-content-center w-9 h-9 rounded-md bg-info-light dark:bg-info text-info dark:text-info-light">
                                            <IconCreditCard />
                                        </div>
                                        <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                                            <h6 className="text-white-dark text-base dark:text-white-dark">
                                                Total Profit :
                                                <span className="block text-base text-[#515365] dark:text-white-light">₹{totalProfit()}</span>
                                            </h6>
                                        </div>
                                    </div>
                                </div>
                            }
                        </div>
                    </div>
                </div>
                {/* Report Table */}
                <div className="panel mt-6">
                    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 mb-5">
                        <div className="flex flex-wrap items-center gap-2">
                            <button className="btn btn-sm whitespace-nowrap flex items-center gap-1.5 h-9 btn-primary" onClick={handleGenerateInvoices}>Generate Invoice</button>
                            <button
                                className="btn btn-sm whitespace-nowrap flex items-center gap-1.5 h-9 btn-primary"
                                onClick={() => {
                                    const toPrint = selectedBookings.size > 0
                                        ? bookings.filter((b) => selectedBookings.has(b._id))
                                        : bookings;
                                    handlePrint(printRef, selectedYear, selectedMonth, role, company?.name, toPrint, filterData.totalCollectedAmount, filterData.balanceAmountToCollect);
                                }}
                            ><IconPrinter className="w-4 h-4" />
                                {selectedBookings.size > 0 ? `Print selected (${selectedBookings.size})` : 'Print'}
                            </button>
                            {![ROLES.VERIFIER].includes(role) && (
                                <button className="btn btn-sm whitespace-nowrap flex items-center gap-1.5 h-9 btn-outline-primary" onClick={openApplyAmount}>
                                    Apply Amount
                                </button>
                            )}
                            <button
        className="btn btn-sm whitespace-nowrap flex items-center gap-1.5 h-9 btn-outline-success"
        onClick={() => setExcelModalOpen(true)}
      >
        <IconFileSpreadsheet className="w-4 h-4" />
        Export Excel
      </button>

      {/* Excel Export Modal */}
      <Transition appear show={excelModalOpen} as={Fragment}>
        <Dialog as="div" open={excelModalOpen} onClose={() => setExcelModalOpen(false)} className="relative z-50">
          <Transition.Child
            as={Fragment}
            enter="ease-out duration-300"
            enterFrom="opacity-0"
            enterTo="opacity-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100"
            leaveTo="opacity-0"
          >
            <div className="fixed inset-0 bg-black bg-opacity-25" />
          </Transition.Child>

          <div className="fixed inset-0 overflow-y-auto">
            <div className="flex min-h-full items-center justify-center p-4 text-center">
              <Transition.Child
                as={Fragment}
                enter="ease-out duration-300"
                enterFrom="opacity-0 scale-95"
                enterTo="opacity-100 scale-100"
                leave="ease-in duration-200"
                leaveFrom="opacity-100 scale-100"
                leaveTo="opacity-0 scale-95"
              >
                <Dialog.Panel className="w-full max-w-md transform overflow-hidden rounded-2xl bg-white p-6 text-left align-middle shadow-xl transition-all dark:bg-gray-800">
                  <Dialog.Title as="h3" className="text-lg font-medium leading-6 text-gray-900 dark:text-white">
                    Export to Excel
                  </Dialog.Title>
                  
                  <div className="mt-4">
                    <p className="text-sm text-gray-500 dark:text-gray-300 mb-4">
                      Select the data you want to include in your Excel export:
                    </p>
                    
                    <div className="grid grid-cols-2 gap-4 max-h-96 overflow-y-auto">
                      {excelExportFields.map(field => (
                        <div key={field.id} className="flex items-center">
                          <input
                            type="checkbox"
                            id={field.id}
                            checked={excelOptions[field.id]}
                            onChange={() => handleExcelOptionChange(field.id)}
                            className="h-4 w-4 text-primary border-gray-300 rounded focus:ring-primary"
                          />
                          <label htmlFor={field.id} className="ml-2 block text-sm text-gray-700 dark:text-gray-300">
                            {field.label}
                          </label>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-6 flex justify-end space-x-3">
                    <button
                      type="button"
                      className="btn btn-outline-primary"
                      onClick={() => setExcelModalOpen(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={generateExcel}
                    >
                      Generate Excel
                    </button>
                  </div>
                </Dialog.Panel>
              </Transition.Child>
            </div>
          </div>
        </Dialog>
      </Transition>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex h-9 rounded-full border border-[#e0e6ed] dark:border-[#253b5c] overflow-hidden">
                                {[
                                    { key: 'all', label: 'All' },
                                    { key: 'zero', label: 'Received = 0' },
                                    { key: 'partial', label: 'Part-paid' },
                                    { key: 'received', label: 'Received' },
                                ].map((f) => (
                                    <button
                                        key={f.key}
                                        type="button"
                                        className={`px-3 text-xs font-semibold whitespace-nowrap transition-colors ${paidFilter === f.key ? 'bg-primary text-white' : 'bg-white dark:bg-[#1b2e4b] text-[#515365] dark:text-white-dark'}`}
                                        onClick={() => setPaidFilter(f.key as 'all' | 'zero' | 'partial' | 'received')}
                                    >
                                        {f.label}
                                    </button>
                                ))}
                            </div>
                            <label className="flex items-center gap-2 h-9 px-3 mb-0 rounded-full border border-[#e0e6ed] dark:border-[#253b5c] cursor-pointer text-xs font-semibold whitespace-nowrap">
                                <input type="checkbox" className="form-checkbox" checked={invoiceMissing} onChange={(e) => setInvoiceMissing(e.target.checked)} />
                                No invoice number
                            </label>
                            <label className="flex items-center gap-2 h-9 px-3 mb-0 rounded-full border border-[#e0e6ed] dark:border-[#253b5c] cursor-pointer text-xs font-semibold whitespace-nowrap" title="Show bookings from every month, including old pending ones">
                                <input type="checkbox" className="form-checkbox" checked={allDates} onChange={(e) => setAllDates(e.target.checked)} />
                                All dates
                            </label>
                            <div>
                                <input type="text" className="form-input h-9 py-0 rounded-full w-52" placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} />
                            </div>
                        </div>
                    </div>
                    {selectedBookings.size > 0 && [ROLES.ADMIN, ROLES.SECONDARY_ADMIN, ROLES.VERIFIER, ROLES.accountant, ROLES.Manager].includes(role) && (
                        <div className="flex flex-wrap items-center gap-3 mb-4 p-3 rounded-md bg-primary-light dark:bg-[#1b2e4b]">
                            <span className="font-semibold">{selectedBookings.size} selected</span>
                            <input
                                type="text"
                                className="form-input w-56"
                                placeholder="Invoice number e.g. PMNA/26-27/314"
                                value={bulkInvoice}
                                onChange={(e) => setBulkInvoice(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') applyBulkInvoice(); }}
                            />
                            <button type="button" className="btn btn-success" disabled={bulkSaving} onClick={applyBulkInvoice}>
                                {bulkSaving ? 'Saving...' : 'Set invoice number for selected'}
                            </button>
                            {Array.from(selectedBookings.values()).some((b: Booking) => b && canMarkPaid(b)) && (
                                <button type="button" className="btn btn-outline-success" disabled={bulkSaving} onClick={() => markBalancePaid(Array.from(selectedBookings.values()))}>
                                    Mark balance paid ({Array.from(selectedBookings.values()).filter((b: Booking) => b && canMarkPaid(b)).length} part-paid)
                                </button>
                            )}
                            <button type="button" className="btn btn-outline-dark" onClick={() => setSelectedBookings(new Map())}>
                                Clear selection
                            </button>
                        </div>
                    )}
                    <div className="datatables">
                        <DataTable
                            fetching={isLoading}
                            totalRecords={totalRecords}
                            recordsPerPage={pageSize}
                            page={page}
                            onPageChange={(p) => setPage(p)}
                            recordsPerPageOptions={[10, 20, 50,100,200,500]}
                            onRecordsPerPageChange={(newPageSize) => {
                                setPageSize(newPageSize);
                                setPage(1);
                            }}
                            withColumnBorders
                            highlightOnHover
                            striped
                            minHeight={300}
                            columns={cols}
                            rowClassName={(record) =>
                                record.approve ? classes.disabledRow : ''
                            }
                            records={[
                                ...(bookings || [])?.map(item => ({ ...item, id: item._id })),
                                ...(Array.isArray(bookings) && bookings.length > 0
                                    ? [{ _id: 'total', id: 'total', isTotalRow: true } as Booking]
                                    : [])
                            ]}
                        />
                        {/* Modal for balance applay  */}
                        <div className="mb-5">
                            <Transition appear show={modal2} as={Fragment}>
                                <Dialog as="div" open={modal2} onClose={() => setModal2(false)}>
                                    <Transition.Child
                                        as={Fragment}
                                        enter="ease-out duration-300"
                                        enterFrom="opacity-0"
                                        enterTo="opacity-100"
                                        leave="ease-in duration-200"
                                        leaveFrom="opacity-100"
                                        leaveTo="opacity-0"
                                    >
                                        <div className="fixed inset-0" />
                                    </Transition.Child>
                                    <div className="fixed inset-0 bg-[black]/60 z-[999] overflow-y-auto">
                                        <div className="flex items-center justify-center min-h-screen px-4">
                                            <Transition.Child
                                                as={Fragment}
                                                enter="ease-out duration-300"
                                                enterFrom="opacity-0 scale-95"
                                                enterTo="opacity-100 scale-100"
                                                leave="ease-in duration-200"
                                                leaveFrom="opacity-100 scale-100"
                                                leaveTo="opacity-0 scale-95"
                                            >
                                                <Dialog.Panel as="div" className="panel border-0 p-0 rounded-lg overflow-hidden w-full max-w-md my-8 text-black dark:text-white-dark">
                                                    <div className="flex bg-[#fbfbfb] dark:bg-[#121c2c] items-center justify-between px-5 py-3">
                                                        <button type="button" className="text-white-dark hover:text-dark" onClick={() => setModal2(false)}>
                                                        </button>
                                                    </div>
                                                    <div className="p-5 text-center">
                                                        <p className=''>
                                                            Total Balance : {totalSelectedBalance}
                                                        </p>
                                                        <p className=''>
                                                            Amount Received On : {dateFormate(new Date() + '')}
                                                        </p>
                                                        <div className="flex justify-end items-center mt-8 flex-col gap-1 w-full">
                                                            <input
                                                                type="number"
                                                                className='w-full rounded-md py-2 px-3 border-gray-400 outline-1 outline-gray-300'
                                                                placeholder='Enter amount...'
                                                                value={balanceForApplay}
                                                                onChange={(e) => setBalanceForApplay((pre) => e.target.value)}
                                                            />
                                                            <button type="button" className="btn btn-primary w-full" onClick={distributeReceivedAmount}>
                                                                Apply amount
                                                            </button>
                                                        </div>
                                                    </div>
                                                </Dialog.Panel>
                                            </Transition.Child>
                                        </div>
                                    </div>
                                </Dialog>
                            </Transition>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CompanyReport;