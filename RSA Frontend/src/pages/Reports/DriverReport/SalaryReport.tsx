// @ts-nocheck
import { Button } from '@mantine/core';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { DataTable } from 'mantine-datatable';
import Swal from 'sweetalert2'
import { IRootState } from '../../../store';
import Dropdown from '../../../components/Dropdown';
import IconShoppingBag from '../../../components/Icon/IconShoppingBag';
import IconTag from '../../../components/Icon/IconTag';
import IconCreditCard from '../../../components/Icon/IconCreditCard';
import { Driver } from '../DCPReport';
import { Booking } from '../../Bookings/Bookings';
import IconPhone from '../../../components/Icon/IconPhone';
import IconEye from '../../../components/Icon/IconEye';
import { MONTHS, MONTHS_NUMBER, YEARS_FOR_FILTER } from '../constant'
import { axiosInstance as axios, BASE_URL } from '../../../config/axiosConfig';
import IconPrinter from '../../../components/Icon/IconPrinter';
import { handlePrint } from './SalaryPrint';
import { Dialog, Transition } from '@headlessui/react';
import { dateFormate, formattedTime } from '../../../utils/dateUtils';
import IconCashBanknotes from '../../../components/Icon/IconCashBanknotes';
import { ROLES } from '../../../constants/roles';
import { render } from 'react-dom';
import { fetchMonthlyAdvance } from '../../../services/advanceService';
import ReusableModal from '../../../components/modal';

const DriverSalaryReport = () => {

    const [bookings, setBookings] = useState<Booking[]>([]);
    const [driver, serDriver] = useState<Driver | null>(null);
    //Pagination states 
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [totalRecords, setTotalRecords] = useState(0);
    const [isLoading, setIsLoading] = useState(false);

    const [selectedMonth, setSelectedMonth] = useState<string>(  new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date()));
    const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
    const [search, setSearch] = useState('');
    const [selectedBookings, setSelectedBookings] = useState<Map>(new Map());
    const [modal2, setModal2] = useState(false);
    const [startDate, setStartDate] = useState<string>('')
    const [endingDate, setEndingDate] = useState<string>('')
    const [totalCalculatedUpdatedTotalSalary, setTotalCalculatedUpdatedTotalSalary] = useState(0);
    const [totalSalaryForSelectedBooking, setTotalSalaryForSelectedBooking] = useState(0);
    const [balanceSalary, setBalanceSalary] = useState(0);
    const [showSelectedBooking, setShowSelectedBookings] = useState<boolean>(false)
    const [monthlyAdvanceAmount, setMonthlyAdvanceAmount] = useState<number>(0)
    const [transactionId, setTransactionId] = useState('');
    const [transactionModal, setTransactionModal] = useState<boolean>(false)
    // state for update transfer state
    const [editingRowId, setEditingRowId] = useState<string | null>(null);
    const [updatedSalary, setUpdatedSalary] = useState<Record<string, string>>({});

    const role = localStorage.getItem('role') || '';

    const printRef = useRef<HTMLDivElement>(null);
    const navigate = useNavigate();

    const { id } = useParams();

    const isRtl = useSelector((state: IRootState) => state.themeConfig.rtlClass) === 'rtl' ? true : false;

    const totalSalary = bookings.reduce((acc, record) => acc + record.driverSalary, 0);

    const handleEditClick = (rowId: string, currentSalary: number) => {
        setEditingRowId(rowId);
        setUpdatedSalary((prev) => ({ ...prev, [rowId]: currentSalary }));
    };

    const handleSaveClick = async (rowId: string) => {
        const newSalary = updatedSalary[rowId];

        if (newSalary === undefined || newSalary < 0) {
            return Swal.fire("Error", "Salary must be a valid positive number", "error");
        }

        const result = await Swal.fire({
            title: "Are you sure?",
            text: `You are about to update transfer salary to ${newSalary}`,
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#3085d6",
            cancelButtonColor: "#d33",
            confirmButtonText: "Yes, update it!"
        });
        try {

            if (result.isConfirmed) {
                await updateSalary(rowId, newSalary);
                setEditingRowId(null);
                setUpdatedSalary((prev) => ({}));
                fetchBookings()
                Swal.fire("Updated!", "Salary has been updated successfully.", "success");

            }
        } catch (error) {
            Swal.error("error!", "Salary has not updated.", "error");
        }
    };

    const updateSalary = async (bookingId: string, newSalary: number) => {
        const res = await axios.put(`${BASE_URL}/booking/${bookingId}`, { transferedSalary: +newSalary })
        return res
    };

    const handleSelectAll = () => {
        if (selectedBookings.size === bookings.length) {
            // Deselect all
            setSelectedBookings(new Map());
            setShowSelectedBookings(false)
        } else {
            // Select all
            const allIds = new Map(
                bookings
                    .filter(booking => !booking.approved)
                    .map((booking) => [booking._id, booking])
            );
            setSelectedBookings(new Map(allIds));
            if (![ROLES.VERIFIER].includes(role)) {
                setModal2(true)
            }
        }
    };
    // table for selected driver salary
    const colSelectiveBookingSalary = [
        {
            accessor: "fileNumber",
            title: "File Number",
            render: (record: Booking) => (
                <span className={`${record._id === "total" && "font-bold"}`}>{
                    record._id === "total"
                        ? "Total Driver Salary" :
                        record.driverSalary
                }</span>
            )
        },
        {
            accessor: "Total Salary Amount",
            title: "driverSalary",
            render: (record: Booking) => (
                <span className={`${record._id === "total" && "font-bold"}`}>
                    {record._id === "total" ? totalSalaryForSelectedBooking : ((record.driverSalary || 0) - (record.transferedSalary || 0))}
                </span>
            )
        }
    ]
    // table structure for driver salary
    const col = [
        { accessor: '#', title: '#', render: (record, index: number) => record._id !== 'total' && index + 1 },
        {
            accessor: 'actions',
            title: (
                <label className="flex items-center mt-2">
                    <input
                        type="checkbox"
                        name="selectAll"
                        className="mr-2"
                        onChange={handleSelectAll}
                    />
                    <span className='font-bold'>Select All</span>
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
                            const updatedSelection = new Set(prevSelected);
                            if (updatedSelection.has(record._id)) {
                                updatedSelection.delete(record._id);
                            } else {
                                updatedSelection.add(record._id);
                            }
                            return updatedSelection;
                        });
                    }}
                /> : null
        },
        { accessor: 'fileNumber', title: 'File Number' },
        {
            accessor: 'createdAt', title: 'Date', render: (record: Booking) => record.createdAt
                ? new Date(record.createdAt).toLocaleDateString('en-GB')
                : ""

        },
        { accessor: 'serviceType.serviceName', title: 'Service Type' },
        { accessor: 'customerVehicleNumber', title: 'Customer Vehicle Number' },
        {
            accessor: 'totalDistence',
            title: 'Covered Distance',
            render: (record: Booking) => {
                return record._id === 'total' ? "Total Salary" : record.totalDistence
            }
        },
        {
            accessor: 'totalDriverSalary', title: 'Total Driver Salary', render: (record: Booking) => (
                <span style={{ color: record._id === 'total' ? 'red' : 'inherit', fontWeight: record._id === 'total' ? '600' : 'normal', fontSize: record._id === 'total' ? '1.25rem' : 'inherit' }}>
                    {record._id === 'total' ? totalCalculatedUpdatedTotalSalary : record.driverSalary}
                </span>
            )
        },
        {
            accessor: 'transferredSalary',
            title: 'Transferred Salary',
            render: (record: Booking) => {
                return (
                    <>
                        {record._id !== 'total' && (
                            <div className="flex flex-row items-center gap-2">
                                {editingRowId === record._id ? (
                                    <>
                                        <input
                                            type="number"
                                            value={updatedSalary[record._id] || 0}
                                            onChange={(e) => setUpdatedSalary((prev) => ({
                                                ...prev, [record._id]: e.target.value
                                            }))}
                                            className="border p-1 rounded w-20"
                                        />
                                        <button
                                            className="text-xs bg-green-500 py-2 px-2 rounded-md text-white"
                                            onClick={() => handleSaveClick(record._id)}
                                        >
                                            Save
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <span>{record.transferedSalary || 0}</span>
                                        {
                                            (record.driverSalary - (record.transferedSalary || 0)) !== 0 && <button
                                                className="text-xs bg-primary py-2 px-2 rounded-md text-white"
                                                onClick={() => handleEditClick(record._id, (record.driverSalary - (record.transferedSalary || 0)))}
                                            >
                                                Update
                                            </button>
                                        }
                                    </>
                                )}
                            </div>
                        )}
                    </>
                );
            }
        },
        {
            accessor: 'balanceSalary', title: 'Balance Salary', render: (record: Booking) => (
                <span style={{ color: record._id === 'total' ? 'red' : 'inherit', fontWeight: record._id === 'total' ? '600' : 'normal', fontSize: record._id === 'total' ? '1.25rem' : 'inherit' }}>
                    {record._id === 'total' ? balanceSalary : record.driverSalary - (record.transferedSalary || 0)}
                </span>
            )
        },
        {
            accessor: 'viewMore',
            title: 'View More',
            render: (record: Booking) => (
                record._id !== 'total' && <button className='text-blue-500' onClick={() => navigate(`/openbooking/${record._id}`)}><IconEye /></button>
            ),
        },
    ]

    // getting drvier 
    const getDriver = async () => {
        try {
            const response = await axios.get(`${BASE_URL}/driver/${id}`);
            serDriver(response.data);
        } catch (error) {
            console.error("API Error: ", error);
        }
    };

    //Fetch booking related driverID
    const fetchBookings = async () => {
        setIsLoading(true);
        try {
            const response = await axios.get(`${BASE_URL}/booking`, {
                params: {
                    driverId: id,
                    startDate,
                    endingDate,
                    verified: true,
                    search,
                    page,
                    limit: 10000000000
                }
            });

            const data = response.data

            setBookings(data.bookings);
            setTotalRecords(data.total);
        } catch (error) {
            console.error("Error fetching api booking in report section : ", error)
        } finally {
            setIsLoading(false);
        }
    }

    const handleMonth = (month: string) => {
        setSelectedMonth(month);
        updateDateRange(month, selectedYear);

    };

    const handleYear = (year: number) => {
        setSelectedYear(year);
        updateDateRange(selectedMonth, year);

    };

   const updateDateRange = (month: string = '1', year: number) => {
    const monthIndex = new Date(`${month === 'All Months' ? 1 : month} 1, ${year}`).getMonth();
    
    // Start date: First day of the selected month
    const firstDay = new Date(year, monthIndex, 1);
    setStartDate(`${year}-${String(monthIndex + 1).padStart(2, '0')}-01`);
    
    // End date: Last day of the selected month
    const lastDay = new Date(year, month === 'All Months' ? 12 : monthIndex + 1, 0);
    
    // Format the date correctly without timezone issues
    const formattedEndDate = `${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, '0')}-${String(lastDay.getDate()).padStart(2, '0')}`;
    setEndingDate(formattedEndDate);
};

    const handleUpdateDriverBalance = async () => {
        // First show confirmation dialog
        const confirmation = await Swal.fire({
            title: "Are you sure?",
            text: "You are about to update the driver's balance salary. This action cannot be undone.",
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#3085d6",
            cancelButtonColor: "#d33",
            confirmButtonText: "Yes, update it!",
            cancelButtonText: "Cancel"
        });

        // If user confirms, proceed with the update
        if (confirmation.isConfirmed) {
            try {
                const res = await axios.patch(`${BASE_URL}/booking/settle-driver-balance-salary`, {
                    bookingIds: Array.from(selectedBookings.values()),
                    totalAmount: totalSalaryForSelectedBooking,
                    transactionId
                });

                Swal.fire({
                    title: "Success!",
                    text: "Driver balance salary updated successfully.",
                    icon: "success",
                    confirmButtonColor: "#3085d6",
                    confirmButtonText: "OK"
                });
                const selectBookings = bookings.filter((booking) => selectedBookings.has(booking._id))
                navigate('/dcpreport/driverreport/salaryreport/selectiveInvoice', {
                    state: { bookings: selectBookings, role: "driver", transactionId }
                });

            } catch (error) {
                console.error(error);

                Swal.fire({
                    title: "Error!",
                    text: error.response?.data?.message || "Something went wrong!",
                    icon: "error",
                    confirmButtonColor: "#d33",
                    confirmButtonText: "Try Again"
                });
            } finally {
                setTransactionModal(false)
            }
        }
    };

    useEffect(() => {
        getDriver();

        // Calculate the first and last day of the current month
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();

        const firstDay = new Date(year, month, 2).toISOString().split('T')[0];
        const lastDay = new Date(year, month + 1, 0).toISOString().split('T')[0];

        // Update the state
        setStartDate(firstDay);
        setEndingDate(lastDay);
    }, []);

    // Fetch bookings only after startDate and endingDate are updated
    useEffect(() => {
        if (startDate && endingDate) {
            fetchBookings();
        }
    }, [startDate, endingDate, selectedMonth, selectedYear]);

    // calculat the total salary
    useEffect(() => {
        const calculatedTotal = bookings.reduce((acc, booking: Booking) => {
            const driverSalary = parseFloat(booking.driverSalary) || 0; // Ensure it's a valid number
            return acc + driverSalary;
        }, 0);


        setTotalCalculatedUpdatedTotalSalary(calculatedTotal);

        if (bookings.length) {
            const total = bookings
                .reduce((acc, booking) => acc + ((booking.driverSalary || 0) - (booking.transferedSalary || 0)), 0);

            setBalanceSalary(total);
        } else {
            setBalanceSalary(0);
        }

    }, [bookings]);

    useEffect(() => {
        if (selectedBookings.size) {
            const total = bookings
                .filter((booking) => selectedBookings.has(booking._id))
                .reduce((acc, booking) => acc + ((booking.driverSalary || 0) - (booking.transferedSalary || 0)), 0);
            setTotalSalaryForSelectedBooking(total)
        }
        if (selectedBookings.size && selectedBookings.size > 0) {
            setShowSelectedBookings(true)
        } else {
            setShowSelectedBookings(false)
        }
    }, [selectedBookings])

    useEffect(() => {
        if (driver?._id) {
            getMonthlyAdvance()
        }
    }, [driver, startDate, endingDate])

    const getMonthlyAdvance = async () => {
        const data = await fetchMonthlyAdvance(driver?._id, startDate, endingDate)
        setMonthlyAdvanceAmount(data?.data?.monthlyAdvanceAmount)
    }

    const handleSalaryTransation = async () => {
        setTransactionModal(true)
    }

    return (
        <div>
            <div className="pt-5">
                <div className="grid grid-cols-1 md:grid-cols-1 gap-5 my-2 ">
                    <div className="panel">
                        {/* month , year filter */}
                        <div className="mb-5 flex justify-between items-center">
                            {/* <h5 className="font-semibold text-lg dark:text-white-light">Filter Monthly Report</h5> */}
                            <h5 className="font-semibold text-xl dark:text-white-light">
                                Salary Report
                                <span className='text-red-500 ml-1 font-bold'>
                                    {driver?.name}
                                </span>
                            </h5>
                            <div className='flex justify-end'>
                                <div className="inline-flex mb-5 mr-2">
                                    <button className="btn btn-outline-primary ltr:rounded-r-none rtl:rounded-l-none">
                                        {selectedMonth}
                                    </button>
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
                                    <button className="btn btn-outline-primary ltr:rounded-r-none rtl:rounded-l-none">
                                        {selectedYear}
                                    </button>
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
                        {/* section for driver salary data (summary) */}
                        <div className='grid grid-cols-1 md:grid-cols-2 gap-3' ref={printRef}>
                            {/* driver salary reports */}
                            <div className="space-y-4" >
                                <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                                    <div className="flex items-center justify-between p-4 py-4">
                                        <div className="grid place-content-center w-9 h-9 rounded-md bg-danger-light dark:bg-danger text-danger dark:text-secondary-light">
                                            <IconShoppingBag />
                                        </div>
                                        <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                                            <h6 className="text-white-dark text-base font-bold  dark:text-white-dark">
                                                Total Advance Amount
                                                <span className="block text-base text-red-500 dark:text-white-light">{driver?.totalAdvance ? '₹' + driver.totalAdvance : 'No advance payment made'}</span>
                                            </h6>
                                        </div>
                                    </div>
                                </div>
                                <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                                    <div className="flex items-center justify-between p-4 py-4">
                                        <div className="grid place-content-center w-9 h-9 rounded-md bg-secondary-light dark:bg-secondary text-secondary dark:text-secondary-light">
                                            <IconShoppingBag />
                                        </div>
                                        <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                                            <h6 className="text-white-dark text-base  dark:text-white-dark">
                                                Advance Amount
                                                <span className="block text-base text-[#515365] dark:text-white-light">{driver?.advance ? '₹' + driver.advance : 'No advance payment made'}</span>
                                            </h6>
                                        </div>
                                    </div>
                                </div>
                                <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                                    <div className="flex items-center justify-between p-4 py-4">
                                        <div className="grid place-content-center w-9 h-9 rounded-md bg-info-light dark:bg-info text-info dark:text-info-light">
                                            <IconCashBanknotes />
                                        </div>
                                        <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                                            <h6 className="text-white-dark text-base dark:text-white-dark">
                                                Salary in {selectedMonth}
                                                <span className="block text-base text-[#515365] dark:text-white-light">₹ {totalCalculatedUpdatedTotalSalary}</span>
                                            </h6>
                                        </div>
                                    </div>
                                </div>
                                <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                                    <div className="flex items-center justify-between p-4 py-4">
                                        <div className="grid place-content-center w-9 h-9 rounded-md bg-info-light dark:bg-green text-green-500 dark:text-info-light">
                                            <IconCashBanknotes />
                                        </div>
                                        <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                                            <h6 className="text-white-dark text-base dark:text-white-dark">
                                                {balanceSalary - (driver?.cashInHand || 0) >= 0 ? 'Balance to give to Driver' : 'Balance to get to office'}
                                                <span className="block text-base text-[#515365] dark:text-white-light">
                                                    ₹ {Math.abs(balanceSalary - (driver?.cashInHand || 0))}
                                                </span>
                                            </h6>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            {/* driver cash in hand  */}
                            <div className=" w-full flex flex-col items-center justify-center border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                                <h5 className="font-semibold text-lg dark:text-white-light mb-3">Net Total Amount in Hand</h5>
                                <p className="text-2xl font-bold text-primary">
                                    ₹ {driver?.cashInHand}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
                {/* Report Table */}
                <div className="panel mt-6">
                    <div className="flex justify-between md:items-center md:flex-row flex-col mb-5 ">
                        <div className=''>
                            <h3 className='text-lg font-semibold'>
                                Driver Salary Details
                            </h3>
                        </div>
                        <div className='flex gap-1'>
                            {/* <button className='btn btn-primary'
                            onClick={handleGenerateInvoices}
                            >Generate Invoice</button> */}
                            <button
                                className='btn btn-primary'
                                onClick={() => handlePrint(
                                    printRef,
                                    selectedYear,
                                    selectedMonth,
                                    role,
                                    driver,
                                    bookings,
                                    totalCalculatedUpdatedTotalSalary,
                                    balanceSalary
                                )}
                            ><IconPrinter />Print</button>
                        </div>
                    </div>
                    <div className="datatables">
                        <DataTable
                            columns={col}
                            withColumnBorders
                            highlightOnHover
                            striped
                            minHeight={400}
                            fetching={isLoading}
                            records={[
                                ...bookings.filter((booking) => booking._id),
                                ...(Array.isArray(bookings) && bookings.length > 0
                                    ? [{
                                        _id: 'total',
                                        fileNumber: '',
                                        date: '',
                                        serviceType: '',
                                        customerVehicleNumber: '',
                                        coveredDistance: 'Total Salary',
                                        totalDriverSalary: totalCalculatedUpdatedTotalSalary,
                                        transferredSalary: 'Balance',
                                        balanceSalary: balanceSalary.toFixed(2),
                                        actions: '',
                                    }]
                                    :
                                    []
                                )]}
                        />
                    </div>
                </div>
                {
                    showSelectedBooking &&
                    <div className="panel mt-6">
                        <div className="flex md:items-center md:flex-row flex-col mb-5 ">
                            <div className=''>
                                <h3 className='text-lg font-semibold'>
                                    Selected Bookings Total Salary
                                </h3>
                            </div>
                        </div>
                        <div className="datatables">
                            <DataTable
                                columns={colSelectiveBookingSalary}
                                withColumnBorders
                                highlightOnHover
                                striped
                                minHeight={200}
                                records={[
                                    ...bookings.filter((booking) => selectedBookings.has(booking._id)),
                                    {
                                        _id: 'total',
                                        fileNumber: '',
                                        driverSalary: 0
                                    }
                                ]}
                            />
                        </div>
                        <div className='flex justify-between items-center'>
                            <h1 className='text-lg font-semibold'>Total Salary: {totalSalaryForSelectedBooking}</h1>
                            <div className="flex items-center gap-5 ltr:ml-auto rtl:mr-auto">
                                <div className='flex gap-1'>
                                    <button
                                        className='btn btn-primary'
                                        onClick={handleSalaryTransation}
                                    >Confirm</button>
                                </div>
                            </div>
                        </div>
                    </div>
                }
            </div>
            {/* Modal for balance applay  */}
            <div className="mb-5">
                <Transition appear show={false} as={Fragment}>
                    <Dialog as="div" open={false} onClose={() => {
                        // setModal2(false)
                        // setSelectedBookings(new Map());
                    }}>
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
                                            <button type="button" className="text-white-dark hover:text-dark"
                                            // onClick={() => setModal2(false)}
                                            >
                                            </button>
                                        </div>
                                        <div className="p-5 text-center">
                                            <p className=''>
                                                Total Balance : 12
                                            </p>
                                            <p className=''>
                                                Amount Received On : {dateFormate(new Date() + '')}
                                            </p>
                                            <div className="flex justify-end items-center mt-8 flex-col gap-1 w-full">
                                                <input
                                                    type="number"
                                                    className='w-full rounded-md py-2 px-3 border-gray-400 outline-1 outline-gray-300'
                                                    placeholder='Enter amount...'
                                                // value={balanceForApplay}
                                                // onChange={(e) => setBalanceForApplay((pre) => e.target.value)}
                                                />
                                                <button type="button" className="btn btn-primary w-full"
                                                // onClick={distributeReceivedAmount}
                                                >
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
            <ReusableModal isOpen={transactionModal} onClose={() => setTransactionModal(false)} title='Enter Salary Details'>
                <p className="mb-4">Total Salary: {totalSalaryForSelectedBooking}</p>

                <div className="mb-4">
                    <label className="block text-sm font-medium mb-1">Total Salary Amount:</label>
                    <input
                        type="number"
                        value={totalSalaryForSelectedBooking}
                        onChange={(e) => setTotalSalaryForSelectedBooking(e.target.value)}
                        placeholder="Enter amount"
                        className="w-full p-2 border border-gray-300 rounded"
                    />
                </div>

                <div className="mb-6">
                    <label className="block text-sm font-medium mb-1">Transaction ID:</label>
                    <input
                        type="text"
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value)}
                        placeholder="Enter transaction ID"
                        className="w-full p-2 border border-gray-300 rounded"
                    />
                </div>

                <div className="flex justify-end space-x-2">
                    <button
                        onClick={() => setTransactionModal(false)}
                        className="px-4 py-2 bg-red-500 text-white rounded hover:bg-red-600"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleUpdateDriverBalance}
                        className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
                    >
                        Confirm
                    </button>
                </div>
            </ReusableModal>
        </div>
    );
};
export default DriverSalaryReport;
